# Baton

**Paste the ticket. Pass the baton.** A Claude Code plugin where agents work one at a time to turn a pasted ticket into an approved refined ticket, a plan, one approved commit per task across your backend, frontend and infra repos, and a QA report for testers.

📖 **Documentation:** https://girmadashaw.github.io/baton/

```bash
claude plugin marketplace add GirmadaShaw/baton
claude plugin install baton@baton
```

Then, in your workspace folder: `/baton:baton-init`, paste a ticket into `tickets/<id>/ticket.md`, and run `/baton:baton <id>`.

Try it on a sample project: `npm run sample`, then see [Try it on the sample](https://girmadashaw.github.io/baton/try-it.html).

Development: `npm test` (Node 22+), `claude plugin validate .`
