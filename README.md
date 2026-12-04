# CartLedger

Earnings, mileage, expense and weather tracker for a shopper in Bridgewater, Nova Scotia.
React + TypeScript, Firebase Authentication and Cloud Firestore, installable as a phone app.

## 1. Firebase (about 10 minutes)
1. Create a project at https://console.firebase.google.com.
2. Build > Authentication > Get started. Enable **Email/Password** and **Google**.
3. Build > Firestore Database > Create database, in **production mode**. Pick a Canadian region (the region cannot be changed later).
4. Firestore > Rules: paste the contents of `firestore.rules` and **Publish**.
5. Project settings > Your apps > add a **Web app**. Copy apiKey, authDomain, projectId and appId.

## 2. Run locally
    cp .env.example .env.local    # fill in the four values
    npm install
    npm run dev

`npm run build` type-checks and builds. `npm run preview` serves the build, including the service worker.

## 3. Deploy to Vercel
1. Push this folder to a private GitHub repository. Commit the `package-lock.json` that npm install creates.
2. In Vercel, import the repository (framework preset: Vite).
3. Add the four `VITE_FIREBASE_*` environment variables, then deploy. Redeploy after changing them.
4. Firebase > Authentication > Settings > Authorized domains: add your `your-app.vercel.app` domain.

## 4. Lock it to yourself
Create your own account first. Then in Firebase > Authentication > Settings > User actions, turn off **Enable create (sign-up)**.
Otherwise anyone who finds the address can make an account. The rules stop them reading your records, but they would use your quota.

## 5. Install on your phone
- iPhone: open the site in Safari, tap Share, then **Add to Home Screen**.
- Android: open the site in Chrome, open the menu, then **Install app** or **Add to Home screen**.

## If Google sign-in fails on the phone
Pop-up sign-in can be unreliable in installed apps, especially on iPhone. Email and password always works.
To make Google more reliable, serve the Firebase sign-in helper from your own domain:
1. Add this to `vercel.json`, using your project ID:

       "rewrites": [{ "source": "/__/auth/:path*", "destination": "https://PROJECT_ID.firebaseapp.com/__/auth/:path*" }]

2. Set `VITE_FIREBASE_AUTH_DOMAIN` to your Vercel domain.
3. In Google Cloud Console > APIs and Services > Credentials, open the web OAuth client and add
   `https://your-app.vercel.app/__/auth/handler` to the authorized redirect URIs.
4. Redeploy.

## Data
- Records live in Firestore under `users/{your id}/` and sync between devices.
- Entries made offline are kept on the device and sent when the app is next open with a connection.
- Signing out clears the device cache.
- Export JSON now and then as your own backup. Keep original receipts.
- Screenshots and receipts are read on the device and are not uploaded. Tesseract.js downloads its engine on first use.
- The weather cache stays on each device. Open-Meteo's free tier is for non-commercial use.

## How figures are calculated
- Gross: batch pay + tips + boosts + adjustments.
- Daily net: gross, minus business km x (year's vehicle costs / total km), minus the business share of other expenses paid that day.
  Without start and current odometer readings, vehicle costs are left out of net.
- Fuel economy: full tank to full tank, using odometer readings entered with fuel purchases.
- With a car consumption entered on Insights, daily net costs fuel as km x L/100km x price. Tax figures still use receipts.
- Batch check: net = offered pay minus km x cost per km. Time = driving + items x minutes + minutes per order.
  Skip if a target is missed by more than 20 percent, borderline if missed by less.
- Marked no-delivery days do not break streaks and are not counted in averages.
- Weekday figures average per day worked. Window and store figures average per shift.
- Dates newer than 7 days use Open-Meteo forecast data and are replaced later by archive data.

Tax figures are estimates, not tax advice. Insurance, registration, interest, lease costs and CCA are not tracked.
