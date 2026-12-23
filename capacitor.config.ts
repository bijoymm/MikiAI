/**
 * Capacitor configuration for packaging the React/Vite `dist` build
 * into an Android (.apk) companion application.
 */
const config = {
  appId: 'com.mavxon.miki',
  appName: 'MIKI AI Assistant',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#060D1A',
    allowMixedContent: false,
  },
};

export default config;
