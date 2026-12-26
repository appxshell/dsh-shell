# Reference

What DSH Shell offers to code, one file per unit. It describes what exists; what is still planned is in the
[design pages](../design/README.md).

| Unit                        | What it is for                                                                                                                                    | Not for                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [DSH protocol](protocol.md) | What the app and the server say to our plugin: read spaces, tasks, decisions and deliverables, and follow their changes (A2A, proto JSON, `Sync`) | Speaking, answering a decision or opening a file, which it can't do yet. Anything of dsh's own web API |
