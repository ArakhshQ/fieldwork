// Whether these pages are running inside the Android/iPhone app (mobile/shell/app-shell.js sets
// window.FieldworkApp before any module runs). The app sells nothing: store rules.
export const inApp = () => typeof window !== 'undefined' && !!window.FieldworkApp;
