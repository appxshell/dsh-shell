# Sign-in

How the host gets into a dsh that someone else started, with nobody passing on the address and the launch token that dsh
prints. It is the one thing the host and our plugin share besides the [DSH protocol](protocol.md): a file, a proof and a
cookie.

## Usage

For the two ends of it: `plugin/src/sign-in/`, which lets the host in, and `host/src/dsh/running.rs`, which finds dsh and
asks. A change to one is a change to the other, and each has a test with the same three values of a proof. `tests/dsh.rs`
runs both against a real dsh.

Search terms: authentication, secret, cookie, running dsh, launch token, loopback.

## When not to use

| Need                                   | Use instead                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| Sign in to a dsh that the host started | The launch token it prints ([how](../design/host.md#how-the-host-reaches-dsh))       |
| Let another device in                  | [Pairing](../design/link.md#pairing-a-device), which is link's and never reaches dsh |
| Call dsh from a program of your own    | dsh's own web API and launch token: this is for the host, and changes with it        |

## What is shared

| What        | Value                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| The file    | `state/dsh-shell/running/<process id>.json` in dsh's folder, for as long as that dsh runs. The folder is 700, the file 600     |
| `origin`    | Where dsh answers, such as `http://127.0.0.1:3080`. Only http on this computer, `127.…` or `[::1]`; otherwise there is no file |
| `secret`    | Made for this run                                                                                                              |
| `startedAt` | In milliseconds since 1970. With several files, the latest dsh that gives the proof is taken                                   |
| The proof   | `GET /dsh-shell/proof?challenge=<64 hex digits>` answers with the HMAC-SHA256 of the challenge under the secret, in hex        |
| The cookie  | `dsh-shell-host=<secret>`, sent with every request and to open the socket                                                      |

## Example

```json
{ "origin": "http://127.0.0.1:3080", "secret": "…", "startedAt": 1798761600000 }
```

The host makes a challenge of its own each time, and sends the secret only once the answer is right.

## What the secret protects

Whoever has the secret has all of dsh, as with the launch token. Why it works this way is in
[0010](../decisions/0010-sign-in-through-the-plugin.md).

| System       | Who can read the file                                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux, macOS | The user who runs dsh, and root: the folder is 700, the file 600 (tested on Linux; macOS unverified)                                                                              |
| Windows      | Whoever can read dsh's folder. In its usual place, the user's profile, that is the user, the system and administrators; a `DSH_HOME` elsewhere may be open to others (unverified) |

- **Kept out**: other users of the computer; web pages, which can't read files and which dsh refuses by origin; other
  computers, since the plugin offers no sign-in when dsh answers beyond this computer; and another program at the
  address of a dsh that was killed, which can't give the proof and never sees the secret.
- **Not kept out**: programs of the same user, the commands dsh's agents run among them. One that reads the file can
  use dsh as the person does, approvals included. The same holds for `.credentials.yaml`, where dsh keeps its cookie
  key and the model keys, so the file adds no one who couldn't get in before.
