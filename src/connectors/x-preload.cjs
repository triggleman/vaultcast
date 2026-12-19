// Runs in the X sign-in window before X's own code. Passkeys can't work in this window
// (Windows shows a "problem signing in with your passkey" box), so X shouldn't offer them.
const { webFrame } = require('electron');
webFrame.executeJavaScript(`
  try { delete window.PublicKeyCredential; } catch (e) {}
  try { Object.defineProperty(navigator, 'credentials', { value: undefined, configurable: true }); } catch (e) {}
`);
