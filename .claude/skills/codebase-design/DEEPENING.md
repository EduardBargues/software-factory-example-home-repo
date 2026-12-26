# Deepening

How to deepen a cluster of shallow modules safely, given its dependencies. Assumes the vocabulary in [SKILL.md](SKILL.md): **module**, **interface**, **seam**, **adapter**.

## Dependency categories

When assessing a candidate for deepening, classify its dependencies. The category determines what the tests fake.

### 1. In-process

Pure computation, in-memory state, no I/O. Always deepenable: merge the modules and test through the new interface directly. Nothing to fake.

### 2. Local-substitutable

Dependencies that have local test stand-ins (PGLite for Postgres, in-memory filesystem). Deepenable if the stand-in exists. The deepened module is tested with the stand-in running in the test suite. The seam is internal; no port at the module's external interface.

### 3. Remote but owned (Ports & Adapters)

Your own services across a network boundary (microservices, internal APIs). The deep module owns the logic and reaches the service through an **adapter**. Tests fake the transport (the HTTP, gRPC or queue answers), so the adapter runs for real.

Recommendation shape: *"Put the logic in one deep module with an HTTP adapter behind its interface, and fake the service's HTTP answers in the scenarios."*

### 4. True external

Third-party services (Stripe, Twilio, etc.) you don't control. The deepened module takes the technology's client as a dependency and reaches it through its own adapter. Tests fake the technology's answers, taken from its docs or a recorded response.

## Seam discipline

- **One adapter means a hypothetical seam. Two adapters means a real one.** Don't introduce a port unless production needs at least two adapters; a test fake doesn't count. A single-adapter seam is just indirection.
- **Internal seams vs external seams.** A deep module can have internal seams, private to its implementation, as well as the external seam at its interface. Tests use only the external one.

## Testing strategy: replace, don't layer

- Old unit tests on shallow modules, adapters and helpers become waste once scenarios at the deepened module's interface exist; delete them.
- Write new tests at the deepened module's interface. The **interface is the only test surface**.
- Tests assert on observable outcomes through the interface, not internal state.
- Tests should survive internal refactors, since they describe behaviour, not implementation. If a test has to change when the implementation changes, it's testing past the interface.
