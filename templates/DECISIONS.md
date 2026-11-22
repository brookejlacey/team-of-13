# Decisions

Newest at the top. One entry per decision: what was decided, why and what it rules out.
Never rewrite an old entry; when a decision changes, add a new one that says what it replaces.

## 2026-01-15: Postgres over a document store

**Decided.** The app stores its data in Postgres.

**Why.** Orders, customers and invoices reference each other and the reports join them. A
relational database checks those links for us.

**Rules out.** Storing nested order documents as the source of truth. A cached copy is fine.
