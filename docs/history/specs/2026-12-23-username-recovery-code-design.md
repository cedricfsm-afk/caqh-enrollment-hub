# Username and recovery code

**Why:** a forgotten passcode locks the whole app and, by default, its backups. The owner also wants a username so the app feels personal. Approved 12-23-2026.

**Approaches:** (A, picked) local username plus recovery code: $0, nothing online. (B) Online sign-in only: about $0, but a service to run, and an email reset still can't decrypt. (C) All data online: from about $25 a month, and responsibility for stored SSNs.

**Behavior**
- Setup asks for a username and passcode, then shows a recovery code once. Existing users get the same screen after their next unlock. "Do this later" skips it until the app is next opened.
- Code: 24 characters (120 random bits), no I, L, O or U, in groups of 4. Copy, save as a file, or print. It becomes active only on "Continue", after ticking "I saved my recovery code".
- Lock screen: "Welcome back, NAME". "Forgot passcode?" takes the code and a new passcode; all data stays and the code keeps working.
- Backups made while a code exists open with the passcode or the code. Older backups need the passcode of their day.
- Settings: change username, change passcode (asks the current one), make a new recovery code (asks the passcode; the old code then stops working in the app, but still opens backups made with it).
- Lock screen start over: type DELETE to erase this browser's data.
- The username shows in the top bar and on Today. It is not a security check, is readable while locked, and is not in backups.

**How:** the random data key is wrapped twice, by the passcode and by the code. So SSNs and anything else encrypted with it (saved logins too) stay readable after either changes. The code itself is stored encrypted under the data key, so backups can add a second lock. The backup file stays version 1 with one optional `recovery` part, so an older app can still open it with the passcode.

**Not doing:** email reset, more than one user per browser, showing the current code again.
