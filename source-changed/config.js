/*
 * Noor-e-Tasbeeh — settings the app owner edits
 */
const APP_CONFIG = {
  appName: "Noor-e-Tasbeeh",
  appNameUr: "نورِ تسبیح",
  version: "1.3.9",

  /* Contact email shown on the "About the App" screen */
  CONTACT_EMAIL: "kashif.sid1@gmail.com",

  /* GoatCounter code (free anonymous usage count). Dashboard:
     https://<code>.goatcounter.com — leave empty "" to switch counting off. */
  GOATCOUNTER_CODE: "nooretasbeeh",

  /* After you upload the APK to Google Drive, paste the real share link here
     (see GUIDE-ur.md, step 6). Leave empty until then — the app will simply
     not show a download link. Never put a placeholder link here. */
  APP_DOWNLOAD_URL: "https://drive.google.com/uc?export=download&id=1EZ-JUnd5lQiDegxBCuMAdygSTAlmfM5-",
  /* Address of the website (GitHub Pages). Printed under every shared image and sent with it,
     so anyone who receives a share can open the app and download it from the home screen. */
  SITE_URL: "https://noor-e-tasbeeh.github.io/",
  /* Name shown to people instead of the long link */
  APP_DOWNLOAD_NAME: "Noor-e-Tasbeeh.apk",
  /* Version of the APK that is at the link above (2 = v1.2, 3 = v1.2.8 with background recitation).
     People whose app is older than this see a "new version available" card on the home screen.
     Set to 3 on 29 Oct 2026 after Noor_e_Tasbeeh-v1.2.8.apk was uploaded to the link above (same Drive file). */
  LATEST_APK_VERSION: 3,


  /* Free data sources (no API key needed) */
  QURAN_API: "https://api.alquran.cloud/v1",
  QURAN_AR_EDITION: "quran-uthmani",
  /* Urdu translation by Maulana Muhammad Junagarhi (Ahl-e-Hadith scholar) */
  QURAN_UR_EDITION: "ur.junagarhi",
  HADITH_API: "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1",

  /* Saved Tasbeeh sessions untouched for this many days are removed
     (unless marked "Keep Forever"). */
  TASBEEH_EXPIRY_DAYS: 30,

  /*
   * Daily Hadith — curated list. Only Sahih al-Bukhari numbers are used here
   * because in the chosen source Bukhari numbering matches the standard
   * reference numbers (checked one by one). The text itself is always loaded
   * from the source; nothing is typed by hand.
   * To add more: add a Bukhari number you have checked on sunnah.com.
   */
  DAILY_HADITH: [
    { book: "bukhari", n: 1 },
    { book: "bukhari", n: 13 },
    { book: "bukhari", n: 10 },
    { book: "bukhari", n: 6018 },
    { book: "bukhari", n: 6114 },
    { book: "bukhari", n: 6011 },
    { book: "bukhari", n: 6464 },
    { book: "bukhari", n: 5027 },
    { book: "bukhari", n: 6412 },
    { book: "bukhari", n: 6416 },
    { book: "bukhari", n: 3461 },
    { book: "bukhari", n: 6094 },
    { book: "bukhari", n: 2442 },
    { book: "bukhari", n: 6015 },
    { book: "bukhari", n: 6035 },
    { book: "bukhari", n: 6406 }
  ]
};

if (typeof module !== "undefined") module.exports = APP_CONFIG;
