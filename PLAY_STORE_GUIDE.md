# Game of Kursi — Google Play Store Launch Guide

## What Is Already Prepared in This Project
1. **Play-Store-Safe Parody Roster & Story:** All characters, arenas, and story dialogues in `js/data.js` have been rewritten as original Desi fantasy parody (*Barf Kumar, Aagwali Rani, Chhota Mantri, Chupke Rani, Pahad Pehalwan, Thand Baba*) to avoid copyrighted IP issues.
2. **Built-In Mobile Touch Controls:** `index.html` and `js/main.js` automatically display transparent arcade touch controls on phones/tablets (`Touch Pad: AUTO` toggle on the main menu).
3. **100% Offline Bundle (`www/`):** External Google Font network calls were removed, and `scripts/build-www.js` bundles everything into `www/`.
4. **Capacitor Android Project (`android/`):** Ready to open in Android Studio (`appId: com.singhasan.gameofkursi`, landscape locked).
5. **Privacy Policy (`privacy-policy.html`):** Included and ready to host on GitHub Pages or Netlify.

---

## Remaining Steps to Publish on Google Play Store

### Step 1: Install Android Studio (on Windows)
Since Java / Android SDK is not yet installed on this PC:
1. Download & install **Android Studio** (includes JDK + Android SDK).
2. Run inside this folder whenever you edit web files:
   ```bash
   npm run cap:sync
   ```
3. Open the Android project in Android Studio:
   ```bash
   npx cap open android
   ```

### Step 2: Generate Signed `.aab` (Android App Bundle)
1. In Android Studio, click **Build → Generate Signed Bundle / APK**.
2. Choose **Android App Bundle** (`.aab` — required by Play Store).
3. Create a new Keystore (save the `.jks` file & passwords safely!).
4. Build the **release** bundle (`android/app/release/app-release.aab`).

### Step 3: Prepare Store Graphics
- **App Icon:** `512 × 512 px` PNG (you can export `assets/icon.svg` to PNG or use Android Studio Image Asset Studio for adaptive icons).
- **Feature Graphic:** `1024 × 500 px` PNG banner.
- **Screenshots:** 2–4 landscape gameplay screenshots (`1280×720` or `1920×1080`).
- **Privacy Policy URL:** Host `privacy-policy.html` on GitHub Pages / Netlify / Cloudflare Pages and paste the link in Play Console.

### Step 4: Google Play Console Upload & Testing
1. Register a **Google Play Console** account (\$25 one-time fee).
2. Create App → upload `app-release.aab`.
3. Fill out **Content Rating** (Teen / 12+ for cartoon/fantasy combat) & **Data Safety** (no personal data collected).
4. **Closed Testing (for new personal accounts):** Invite at least 12 testers and run closed testing for 14 days before applying for Production access.
5. Submit for Production review!
