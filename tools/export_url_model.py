#!/usr/bin/env python3
"""Export the phishing-URL ONNX model to the compact files the app reads (pure JavaScript, no ONNX Runtime).

    python3 tools/export_url_model.py [model.onnx] [out_dir]

Defaults: tools/model-source/model.onnx -> app/src/main/assets/web/models/url-scanner/{model.json,weights.bin}
The model (pirocheto/phishing-url-detection, MIT) is a TF-IDF (words + character 1-5-grams) pipeline with five
Platt-calibrated linear classifiers; this script reads the ONNX protobuf directly, so no onnx package is needed.
"""
import sys, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tools', 'model-source', 'model.onnx')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'app', 'src', 'main', 'assets', 'web', 'models', 'url-scanner')
import struct,sys,json
def rv(b,i):
    r=s=0
    while True:
        c=b[i]; i+=1; r|=(c&0x7f)<<s; s+=7
        if c<0x80: return r,i
def fields(b):
    i=0; out=[]
    while i<len(b):
        k,i=rv(b,i); f,w=k>>3,k&7
        if w==0: v,i=rv(b,i)
        elif w==2:
            l,i=rv(b,i); v=b[i:i+l]; i+=l
        elif w==1: v=b[i:i+8]; i+=8
        elif w==5: v=b[i:i+4]; i+=4
        else: raise Exception('wt')
        out.append((f,v))
    return out
def packed_varints(b):
    i=0;o=[]
    while i<len(b):
        v,i=rv(b,i)
        if v>=1<<63: v-=1<<64
        o.append(v)
    return o
def attr(b):
    d={'floats':[],'ints':[],'strings':[]}
    for f,v in fields(b):
        if f==1: d['name']=v.decode()
        elif f==2: d['f']=struct.unpack('<f',v)[0]
        elif f==3: d['i']=v if v<1<<63 else v-(1<<64)
        elif f==4: d['s']=v.decode('utf-8','replace')
        elif f==7:
            d['floats']+= list(struct.unpack('<%df'%(len(v)//4),v)) if isinstance(v,bytes) and len(v)!=4 or len(v)%4==0 and True else []
        elif f==8:
            d['ints']+= packed_varints(v) if isinstance(v,bytes) else [v]
        elif f==9: d['strings'].append(v.decode('utf-8','replace'))
        elif f==20: d['type']=v
    return d
def tensor(b):
    t={'dims':[],'float':[],'int64':[],'int32':[],'str':[]}
    for f,v in fields(b):
        if f==1: t['dims']+= packed_varints(v) if isinstance(v,bytes) else [v]
        elif f==2: t['dt']=v
        elif f==4: t['float']+=list(struct.unpack('<%df'%(len(v)//4),v))
        elif f==5: t['int32']+=packed_varints(v)
        elif f==6: t['str'].append(v.decode('utf-8','replace'))
        elif f==7: t['int64']+=packed_varints(v)
        elif f==8: t['name']=v.decode()
        elif f==9: t['raw']=v
    return t
d=open(SRC,'rb').read()
m=fields(d)
g=[v for f,v in m if f==7][0]
nodes=[];inits={}
for f,v in fields(g):
    if f==1:
        n={'in':[],'out':[],'attrs':{}}
        for k,x in fields(v):
            if k==1:n['in'].append(x.decode())
            elif k==2:n['out'].append(x.decode())
            elif k==3:n['name']=x.decode()
            elif k==4:n['op']=x.decode()
            elif k==7:n['dom']=x.decode()
            elif k==5:
                a=attr(x); n['attrs'][a['name']]=a
        nodes.append(n)
    elif f==5:
        t=tensor(v); inits[t['name']]=t

byname={n['name']:n for n in nodes}
def vec(n):
    a=byname[n]['attrs']
    pool=a['pool_strings']['strings']; counts=a['ngram_counts']['ints']; idx=a['ngram_indexes']['ints']
    mn=a['min_gram_length']['i']; mx=a['max_gram_length']['i']
    return pool,counts,idx,mn,mx
out={}
for key,node in (('word','TfIdfVectorizer'),('char','TfIdfVectorizer1')):
    pool,counts,idx,mn,mx=vec(node)
    # gram boundaries (token units)
    starts=list(counts)+[len(pool)]
    grams={}; total=0
    gi=0
    for n in range(mn,mx+1):
        s=starts[n-1]; e=starts[n] if n<len(starts) else len(pool)
        if n==mx: e=len(pool)
        for p in range(s,e,n):
            g=pool[p:p+n]
            k='\x01'.join(g) if key=='word' else ''.join(g)
            grams[k]=idx[gi]; gi+=1
    print(key,'pool',len(pool),'grams',gi,'idx',len(idx),'maxidx',max(idx),'mn',mn,'mx',mx)
    assert gi==len(idx)
    out[key]={'n':mx,'dim':max(idx)+1,'grams':grams}
dim=out['word']['dim']+out['char']['dim']
print('dims',out['word']['dim'],out['char']['dim'],dim)
cl=[byname['LinearClassifier'+s]['attrs'] for s in ['','1','2','3','4']]
W=bytearray(); icpt=[]
for a in cl:
    c=a['coefficients']['floats']; assert len(c)==2*dim,(len(c),dim)
    W+=struct.pack('<%df'%dim,*c[dim:2*dim])     # class-1 row
    icpt.append(a['intercepts']['floats'][1])
ab=[(inits[x]['float'][0],inits[y]['float'][0]) for x,y in [('a','b'),('a1','b1'),('a2','b2'),('a3','b3'),('a4','b4')]]
meta={'format':'passaura-url-model-1','source':'pirocheto/phishing-url-detection (MIT)','wordDim':out['word']['dim'],'charDim':out['char']['dim'],
 'dim':dim,'charN':out['char']['n'],'icpt':icpt,'a':[x for x,_ in ab],'b':[y for _,y in ab],'word':out['word']['grams'],'char':out['char']['grams']}
os.makedirs(OUT,exist_ok=True)
open(os.path.join(OUT,'model.json'),'w',encoding='utf-8').write(json.dumps(meta,ensure_ascii=False,separators=(',',':')))
open(os.path.join(OUT,'weights.bin'),'wb').write(W)
print('sizes',os.path.getsize(os.path.join(OUT,'model.json')),len(W))
