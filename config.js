// Personal config. These keys ship to the browser: restrict each one in Google Cloud
// (YouTube Data API v3 only + HTTP referrer https://lokesh-a-dev.github.io/*).
window.WAVE_CONFIG = {
  // Tried in order. When one runs out of daily quota (or is rejected), Wave switches to the next
  // and skips the used-up one until YouTube's quota resets (midnight Pacific time).
  ytKeys: [
    "AIzaSyAVR7XRf3TY4sLD0iLFvs3ed0gJGO_dv4I",
    "AIzaSyBCWQXUqx72_xWRzJopY9Hv48lV77gKaAs",
    "AIzaSyCmwWI1AE45MUnUU7xpODLMUeD-X7CO6jo",
    "AIzaSyDeVb0lK6jSkES_0Hy1XJHlFot_n7sqX8I",
    "AIzaSyCdkBYvO-TsLBS3SvshQ9xeGUCnUuXEZEA",
  ],
  // Optional cross-device sync: paste your Firebase web config object here, or leave null.
  firebase: null
  // firebase: { apiKey: "...", authDomain: "...", projectId: "...", appId: "..." }
};
