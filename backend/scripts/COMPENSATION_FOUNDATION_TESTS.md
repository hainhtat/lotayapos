# Compensation foundation persistence tests

Run the focused persistence suite from `backend`:

```sh
npm run test:compensation-foundation
```

The runner creates a uniquely named SQLite database under the operating
system's temporary directory, executes the checked-in SQLite migration SQL in
order, and sets
`COMPENSATION_FOUNDATION_TEST_DATABASE_URL` and `DATABASE_URL` for the Jest
process. It disconnects Prisma and removes only the temporary directory it
created when the process exits. No database environment setup is needed for
this command.

In this environment, `prisma migrate deploy` against a new SQLite file exits
with a generic `Schema engine error`, including outside the restricted
execution sandbox. The focused runner uses the repository's SQLite driver to
apply the exact migration files so the persistence checks remain runnable; it
does not alter migration contents or Prisma's production defaults.

The persistence test validates `COMPENSATION_FOUNDATION_TEST_DATABASE_URL`
before importing the shared Prisma client. Direct Jest invocation therefore
requires that variable to point to a file named `compensation-foundation.db`
inside a temporary directory prefixed with `lotaya-compensation-foundation-`.
The default `file:./dev.db`, other development files, and PostgreSQL URLs are
rejected. PostgreSQL is not part of this persistence test suite; the existing
PostgreSQL test runner continues to require its separately configured local
`*_test` database.
