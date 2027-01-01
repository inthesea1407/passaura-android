package com.inthesea.passaura.autofill;

import com.inthesea.passaura.VaultRecord;
import java.util.Locale;

/** Local, deny-by-default trust decision for Android Autofill. */
public final class TrustGuard {
    public static final int BLOCK = 0;
    public static final int CONFIRM = 1;
    public static final int AUTO = 2;
    private TrustGuard() {}

    public static Decision evaluate(VaultRecord record, String currentDomain, String currentPackage) {
        String savedDomain = LoginMatcher.normalize(record == null ? "" : (record.domain == null || record.domain.isEmpty() ? record.url : record.domain));
        String savedPackage = lower(record == null ? "" : record.packageName);
        String pkg = lower(currentPackage);
        // A web domain only counts as evidence when a browser asserted it: Android lets any app
        // set an arbitrary webDomain on its own form (ViewStructure.setWebDomain is not limited to
        // browsers). For every other package the request is judged as a native app, so the domain
        // branch below is skipped and only a package match (always confirmed) can release a login.
        String current = WebTrust.isBrowser(currentPackage) ? LoginMatcher.normalize(currentDomain) : "";
        boolean financial = isFinancial(record, savedDomain);
        if (!current.isEmpty()) {
            if (!savedDomain.isEmpty() && savedDomain.equals(current)) {
                return new Decision(financial ? CONFIRM : AUTO, financial ? "FINANCIAL_CONFIRM" : "EXACT_DOMAIN",
                        financial ? "حساب مالي: يلزم تأكيدك قبل الملء" : "النطاق مطابق تمامًا");
            }
            if (!savedDomain.isEmpty() && isSubdomain(current, savedDomain)) {
                return new Decision(CONFIRM, "SUBDOMAIN", "النطاق الحالي نطاق فرعي للنطاق المحفوظ");
            }
            AppCatalogNative cat = AppCatalogNative.cached();
            if (cat != null && !financial) {
                String recSite = savedPackage.isEmpty() ? "" : cat.matchDomainForPackage(savedPackage);
                boolean viaApp = !recSite.isEmpty() && (recSite.equals(current) || isSubdomain(current, recSite) || cat.sameFamily(recSite, current));
                boolean viaFamily = !savedDomain.isEmpty() && cat.sameFamily(savedDomain, current);
                if (viaApp || viaFamily) return new Decision(CONFIRM, "CATALOG_MATCH", "موقع مرتبط بنفس الحساب حسب كتالوج PassAura: يلزم تأكيدك");
            }
            return new Decision(BLOCK, "DOMAIN_MISMATCH", "تم منع الملء لأن النطاق الحالي لا يطابق النطاق المحفوظ");
        }
        if (!pkg.isEmpty() && !savedPackage.isEmpty() && pkg.equals(savedPackage)) {
            return new Decision(CONFIRM, financial ? "FINANCIAL_PACKAGE_CONFIRM" : "PACKAGE_MATCH",
                    financial ? "تطبيق مالي: يلزم تأكيدك قبل الملء" : "لا يوجد نطاق ويب؛ تم العثور على تطابق التطبيق فقط");
        }
        AppCatalogNative cat2 = AppCatalogNative.cached();
        if (cat2 != null && !financial && !pkg.isEmpty() && !savedDomain.isEmpty()) {
            String appSite = cat2.matchDomainForPackage(pkg);
            if (!appSite.isEmpty() && (savedDomain.equals(appSite) || isSubdomain(appSite, savedDomain) || cat2.sameFamily(savedDomain, appSite)))
                return new Decision(CONFIRM, "CATALOG_APP_MATCH", "تطبيق موقعه مطابق للحساب المحفوظ حسب كتالوج PassAura: يلزم تأكيدك");
        }
        return new Decision(BLOCK, "NO_TRUST_CONTEXT", "لم يمكن التحقق من نطاق الموقع أو هوية التطبيق");
    }

    private static boolean isFinancial(VaultRecord r, String domain) {
        String category = lower(r == null ? "" : r.category);
        if (category.contains("بنوك") || category.contains("محافظ") || category.contains("مالية") || category.contains("مدفوعات") || category.contains("bank") || category.contains("wallet") || category.contains("finance") || category.contains("payment")) return true;
        String[] trusted = {"nbe.com.eg","banquemisr.com","cibeg.com","qnbalahli.com","bdcegypt.com","alexbank.com","aaib.com","hsbc.com.eg","aib.com.eg","instapay.eg","web.vodafone.com.eg","te.eg","telda.app","khazna.app","fawry.com","paymob.com","valu.com.eg","paypal.com","wise.com","revolut.com","payoneer.com","skrill.com","neteller.com","cash.app","venmo.com","zellepay.com","stripe.com","wallet.google","binance.com","coinbase.com","kraken.com","metamask.io"};
        for (String d : trusted) if (domain.equals(d) || domain.endsWith("." + d)) return true;
        return false;
    }
    private static boolean isSubdomain(String current, String parent) { return current.endsWith("." + parent) && !current.equals(parent); }
    private static String lower(String s) { return s == null ? "" : s.trim().toLowerCase(Locale.ROOT); }
    public static boolean looksLikeDeceptiveDomain(String currentDomain, String savedDomain) {
        String c=LoginMatcher.normalize(currentDomain), s=LoginMatcher.normalize(savedDomain); if(c.isEmpty()||s.isEmpty()||c.equals(s))return false;
        String[] cl=c.split("\\."), sl=s.split("\\."); if(cl.length<2||sl.length<2)return false;
        String cb=cl[cl.length-2], sb=sl[sl.length-2]; if(cb.equals(sb))return true; if(cb.startsWith(sb+"-")||cb.endsWith("-"+sb))return true; return normalizedDistance(cb,sb)<=0.35;
    }
    private static double normalizedDistance(String a,String b){int max=Math.max(a.length(),b.length());if(max==0)return 0;int[] prev=new int[b.length()+1],cur=new int[b.length()+1];for(int j=0;j<=b.length();j++)prev[j]=j;for(int i=1;i<=a.length();i++){cur[0]=i;for(int j=1;j<=b.length();j++){int cost=a.charAt(i-1)==b.charAt(j-1)?0:1;cur[j]=Math.min(Math.min(cur[j-1]+1,prev[j]+1),prev[j-1]+cost);}int[] t=prev;prev=cur;cur=t;}return ((double)prev[b.length()])/max;}
    public static final class Decision { public final int level; public final String code,reason; public Decision(int l,String c,String r){level=l;code=c;reason=r;} public boolean allowed(){return level!=BLOCK;} public boolean needsConfirmation(){return level==CONFIRM;} }
}
