# What to Fake

Fake the **technologies** the code uses, at the point where our code meets them:

- external APIs: their HTTP answers
- command-line tools and SDKs
- time and randomness
- a database or the file system only when the real one is impractical: prefer a test database and a temporary folder

Everything we wrote runs for real, **adapters** included. A faked adapter hides its own bugs. Adapters get no tests of their own either: the tests that go through the interface run them.

## A good fake

- **It answers from what it is asked.** Asked for issue 7, it returns issue 7.
- **It fails on a request it doesn't know**, so a wrong repo, path or flag breaks the test.
- **It behaves like the real thing.** Take its answers and errors from a recorded response, or from the dependency's docs or types.
- **It keeps what it was sent**, so a test can check what went outside.

```typescript
// GOOD: the wrong issue number fails the test
const fakeGithub = (issues: Record<number, Issue>) => ({
  sent: [] as string[],
  fetch(url: string) {
    this.sent.push(url);
    const issue = issues[Number(url.split("/").at(-1))];
    if (!issue) throw new Error(`unexpected request: ${url}`);
    return Response.json(issue);
  },
});

// BAD: a deaf fake, any request gets the same answer
const deafGithub = { fetch: () => Response.json({ number: 7 }) };
```

## Making code easy to fake

Pass the technology in instead of creating it inside:

```typescript
// Easy to fake
const processPayment = (order: Order, stripe: Stripe) => stripe.charge(order.total);

// Hard to fake
const processPayment = (order: Order) => new StripeClient(process.env.STRIPE_KEY).charge(order.total);
```
