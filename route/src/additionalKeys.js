/** @type {{ keys: import("hono/utils/jwt/types").HonoJsonWebKey[] }} */
export const appBuildKeys = {
  keys: [
    {
      "kty": "EC",
      "x": "lB7f6ks7Y8eSOm3QihpyFGwvI2GNemRJrB560saKmhc",
      "y": "JVIth2m8YMNFPPr_GtG_RIq4PNZmSi0FcsDLJmka5-8",
      "crv": "P-256",
      "kid": "gha-linux",
    },
    {
      "kty": "EC",
      "x": "uzdLqe8msxzTSsJpE2l38eig4vTTkbzcgu4N78_EPjk",
      "y": "FflCnGTR0yaUUXNDEGO5x2NnJq24CyO6Smz3kXndRZM",
      "crv": "P-256",
      "kid": "gha-win",
    },
  ],
};
