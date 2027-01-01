# Password sign-in alongside the Sign-in Code

A User may set a password in account settings and then sign in with email and password, alongside GitHub and the Sign-in Code. This partly supersedes ADR 0030: registration still happens only through a Sign-in Code or GitHub, so every password belongs to an email already proven to its owner, and the Sign-in Code remains the way in for anyone who never sets one. The site owner asked for the option in December 2026; readers who visit often would rather type a password than wait for mail.

## Considered Options

- **Password registration.** Rejected: it reopens the friction and unverified-email problems ADR 0030 removed, for no gain — the first sign-in already creates the User.
- **A home-grown password store.** Rejected: Better Auth already hashes with scrypt (random salt) into `account.password`, and its reset flow creates the credential account for a User who never had one. Reusing it keeps one auth system.

## Consequences

Password sign-in and reset requests sit behind the Cap captcha and per-IP and per-email rate limits, and a wrong password, an unknown email, and a User without a password all answer the same way. A forgotten password resets through an emailed link valid for one hour; a reset signs out every session, and changing the password in settings signs out every other device. The legacy no-JS sign-in page keeps the Sign-in Code only.
