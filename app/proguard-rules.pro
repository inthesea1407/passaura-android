# PassAura release rules (wall 4).
# The WebView calls these by name from JavaScript; obfuscating them would break the app.
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.inthesea.passaura.bridge.PassAuraBridge { *; }
# Components referenced from the manifest are kept automatically; keep Transfer extras constants readable.
-keepclassmembers class com.inthesea.passaura.TransferActivity { public static final java.lang.String EXTRA_*; }
-dontwarn android.**
# Hide file names / line numbers in stack traces of release builds
-renamesourcefileattribute SourceFile
