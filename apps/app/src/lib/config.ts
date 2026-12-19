// Releases default to the production API. Dev builds can use localhost on a
// simulator or set EXPO_PUBLIC_API_URL to the computer's LAN IP on a phone.
const API_URL_VALUE = __DEV__
  ? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5000'
  : 'https://rajveer-travels.onrender.com';
export const API_URL = API_URL_VALUE.replace(/\/+$/, '');
