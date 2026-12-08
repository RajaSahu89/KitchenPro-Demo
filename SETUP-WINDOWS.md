# KitchenPro setup on Windows (one terminal)

1. Install Node.js 20 or newer (https://nodejs.org).
2. Extract the zip and open the project root in VS Code (folder with `package.json` and `.env`).
3. In the VS Code terminal run:

```powershell
npm install
npm run dev
```

4. Open http://localhost:5173

No MongoDB installation is needed: `.env` has `MONGODB_URI=embedded`, so the backend starts its own database.
First start downloads MongoDB once (needs internet). If Windows Firewall asks for permission for `mongod`, click Allow.

Verification emails are printed in the same terminal while SMTP is empty.
