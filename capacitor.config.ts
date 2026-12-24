// Standalone Capacitor configuration for the Nexaura One Admin Android APK.
// Installs alongside Nexaura One (in.nexauratech.one) using a separate appId.
// Build web bundle first with: npm run build
const config = {
  appId: 'in.nexauratech.one.admin',
  appName: 'Nexaura One Admin',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#0f172a',
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#0f172a',
      showSpinner: false,
    },
  },
};

export default config;
