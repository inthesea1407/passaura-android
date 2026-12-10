# Screen-capture protection

PassAura applies Android `WindowManager.LayoutParams.FLAG_SECURE` to the main vault, authentication, save-login, and autofill-authentication activities. On supported Android devices this asks the OS to block screenshots and ordinary screen recording of those app windows and to hide sensitive task-switcher previews.

## Important limitation
This is not a universal guarantee across every phone, OS, recording app, rooted/modified device, remote-control path, or external camera. An app cannot reliably disable every third-party screen recorder on the entire device. This protection applies to PassAura's native Android windows, not to other apps or a separately opened web/PWA version. Test on target devices before relying on it.
