# Setup
1. console.firebase.google.com: create a project, add a Web app, paste its config into config.js.
2. Authentication > Sign-in method: enable Google. Settings > Authorized domains: add yourname.github.io.
3. Create a Realtime Database, then paste database.rules.json into its Rules tab. Check databaseURL in config.js.
4. Push the folder to GitHub and enable Pages. Locally: python -m http.server (not file://).
5. Test matchmaking with two Google accounts (second one in incognito).

Ratings are calculated in the browser, so a determined cheater can edit them.
Fixing that needs a server (e.g. Cloud Functions, paid Blaze plan).

Piece art: Colin Burnett (cburnett), via lichess.
