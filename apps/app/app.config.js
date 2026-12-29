// Keep cleartext HTTP disabled in release builds; allow it only for local
// LAN development builds when APP_ENV=development or EXPO_PUBLIC_ALLOW_CLEARTEXT=true.
module.exports = ({ config }) => {
  const allowCleartext =
    process.env.APP_ENV === "development" ||
    process.env.EXPO_PUBLIC_ALLOW_CLEARTEXT === "true";

  return {
    ...config,
    android: {
      ...config.android,
      usesCleartextTraffic: allowCleartext,
    },
  };
};
