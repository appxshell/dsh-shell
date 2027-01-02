# Reference

What DSH Shell offers to code, one file per unit. It describes what exists; what is still planned is in the
[design pages](../design/README.md).

| Unit                        | What it is for                                                                                                                                                                          | Not for                                                                                                     |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [DSH protocol](protocol.md) | What the app and the host say to our plugin: read spaces, what is said in them, tasks, decisions and deliverables, follow their changes, and speak in a space (A2A, proto JSON, `Sync`) | Answering a decision or opening a file, which it can't do yet. Anything of dsh's own web API                |
| [Sign-in](sign-in.md)       | What the host and our plugin share so that the host gets into a running dsh: a file, a proof and a cookie                                                                               | Signing in to a dsh that the host started, which prints a launch token; letting devices in, which is link's |
