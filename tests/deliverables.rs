//! What a lead has handed over, opened: its file in pieces, earlier versions, and the pages of a document as pictures, on
//! the host's own computer and on a phone. In a real dsh with our plugin.

use std::{fs, os::unix::fs::symlink};

use crate::{
    lab::{Events, Lab, Session, stands},
    link::{Phone, paired},
    protocol::{added, call, say, until},
};
use dsh_host::{
    Host,
    dsh::{Dsh, Subscription},
    service::{CallError, Status},
};
use dsh_protocol::{
    a2a::{Message, TaskState, part::Content, stream_response},
    dsh::{
        ListSpaceTimelineResponse, OpenFileResponse, Participant, RenderPreviewResponse, SyncFrame,
        sync_frame::Payload,
    },
};
use serde_json::{Value, json};

const MIB: usize = 1 << 20;

/// Bytes that are the same in no two places near each other, so that none can be lost or told twice unseen.
fn bytes(length: usize, seed: u32) -> Vec<u8> {
    let mut state = seed;
    let mut next = || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (state >> 24) as u8
    };
    (0..length).map(|_| next()).collect()
}

/// A document with a page for each of these words.
fn pdf(pages: &[&str]) -> Vec<u8> {
    let kids: Vec<_> = (0..pages.len())
        .map(|at| format!("{} 0 R", 4 + 2 * at))
        .collect();
    let mut objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        format!(
            "<< /Type /Pages /Count {} /Kids [{}] >>",
            pages.len(),
            kids.join(" ")
        ),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
    ];
    for (at, words) in pages.iter().enumerate() {
        objects.push(format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents {} 0 R /Resources << /Font << /F 3 0 R >> >> >>",
            5 + 2 * at
        ));
        let text = format!("BT /F 24 Tf 40 100 Td ({words}) Tj ET");
        objects.push(format!(
            "<< /Length {} >>\nstream\n{text}\nendstream",
            text.len()
        ));
    }
    let mut file = "%PDF-1.4\n".to_owned();
    let mut places = Vec::new();
    for (at, object) in objects.iter().enumerate() {
        places.push(file.len());
        file += &format!("{} 0 obj\n{object}\nendobj\n", at + 1);
    }
    let table = file.len();
    file += &format!("xref\n0 {}\n0000000000 65535 f \n", places.len() + 1);
    for place in &places {
        file += &format!("{place:010} 00000 n \n");
    }
    let count = places.len() + 1;
    file += &format!("trailer\n<< /Size {count} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n");
    file.into_bytes()
}

/// A host whose Space has a lead that hands over the file `name` of the Space's folder each time it is asked.
struct Handing {
    lab: Lab,
    host: Host,
    dsh: Dsh,
    /// The connection lasts for as long as someone can read them.
    _events: Events,
    space: Session,
    name: &'static str,
    frames: Subscription,
}

impl Handing {
    async fn of(name: &'static str) -> Self {
        let present = call(
            "present",
            json!({ "files": [{ "path": name, "description": "As you asked" }] }),
        );
        let lab = Lab::with_scripts(&json!([{ "who": "You lead a Space", "steps": [
            { "answer": present }, { "answer": say("Here it is") },
            { "after": "ask 2", "answer": present }, { "answer": say("Here is the new one") },
        ] }]))
        .await;
        let host = lab.host().await;
        stands(&host, |status| *status == Status::Ready).await;
        let (dsh, events) = lab.connect().await;
        let space = lab.space(&dsh, &[]).await;
        let frames = host.sync().await.unwrap();
        Self {
            lab,
            host,
            dsh,
            _events: events,
            space,
            name,
            frames,
        }
    }

    /// Has the file handed over as it is now, and returns the address of that version and the message it came with.
    async fn version(&mut self, version: u32, content: &[u8]) -> (String, Message) {
        fs::write(self.lab.work().join(self.name), content).unwrap();
        let ask = format!("ask {version}");
        self.space.say(&self.dsh, &ask).await;
        let message = loop {
            let frame = self.frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            if let Some(Payload::A2a(event)) = frame.payload
                && let Some(stream_response::Payload::Message(message)) = event.payload
                && message.parts[0].filename == self.name
            {
                break message;
            }
        };
        until(&mut self.frames, &ask, TaskState::Completed).await;
        (address(&message), message)
    }

    async fn stop(self) {
        self.dsh.stop().await;
        self.host.stop().await;
    }
}

fn address(message: &Message) -> String {
    match &message.parts[0].content {
        Some(Content::Url(url)) => url.clone(),
        other => panic!("{other:?}"),
    }
}

/// The whole file, and how many pieces it came in, as `open` gives them.
async fn whole(open: impl AsyncFn(usize) -> Value) -> (Vec<u8>, usize) {
    let mut file = Vec::new();
    let mut pieces = 0;
    loop {
        let piece: OpenFileResponse = serde_json::from_value(open(file.len()).await).unwrap();
        assert!(piece.data.len() <= MIB);
        file.extend_from_slice(&piece.data);
        pieces += 1;
        if file.len() as i64 >= piece.size {
            return (file, pieces);
        }
        assert!(!piece.data.is_empty(), "it stopped before the end");
    }
}

async fn here(host: &Host, url: &str) -> (Vec<u8>, usize) {
    whole(async |offset| {
        let request = json!({ "url": url, "offset": offset });
        host.call("OpenFile", request).await.unwrap()
    })
    .await
}

async fn there(phone: &Phone, url: &str) -> (Vec<u8>, usize) {
    whole(async |offset| {
        phone
            .get(&format!("/files?url={url}&offset={offset}"))
            .await
    })
    .await
}

#[tokio::test]
async fn a_large_file_opens_in_pieces_in_every_version() {
    let mut handing = Handing::of("photos.bin").await;
    let phone = paired(&handing.host).await;
    let first = bytes(2 * MIB + 12_345, 1);
    let second = bytes(10, 2);
    let (earlier, _) = handing.version(1, &first).await;
    let (later, _) = handing.version(2, &second).await;
    // The versions are copies, and don't need what was handed over any more.
    fs::remove_file(handing.lab.work().join("photos.bin")).unwrap();

    assert!(here(&handing.host, &earlier).await == (first.clone(), 3));
    assert!(there(&phone, &earlier).await == (first, 3));
    assert_eq!(here(&handing.host, &later).await, (second.clone(), 1));
    assert_eq!(there(&phone, &later).await, (second, 1));

    let beyond = phone.get(&format!("/files?url={later}&offset=10")).await;
    assert_eq!(beyond, json!({ "size": "10" }));
    handing.stop().await;
}

#[tokio::test]
async fn an_address_leads_to_nothing_but_what_was_handed_over() {
    let mut handing = Handing::of("note.txt").await;
    let phone = paired(&handing.host).await;
    let (url, _) = handing.version(1, b"Open from ten").await;
    let id = url
        .strip_prefix("dsh-file:")
        .unwrap()
        .strip_suffix("/1")
        .unwrap();
    let kept = handing
        .lab
        .dsh_folder()
        .join("dsh-shell/deliverables")
        .join(id);
    let secret = handing.lab.outside("secret.txt");
    fs::write(&secret, "the person's own").unwrap();

    for address in [
        String::new(),
        "dsh-file:".into(),
        "/etc/passwd".into(),
        "file:///etc/passwd".into(),
        format!("file://{}", secret.display()),
        format!("dsh-file:{}", secret.display()),
        "dsh-file:../../../secret.txt".into(),
        "dsh-file:%2E%2E/%2E%2E/%2E%2E/secret.txt".into(),
        format!("dsh-file:{id}/../{id}/1"),
        format!("dsh-file:{id}/1/note.txt"),
        format!("dsh-file:{id}/1/../../../../../secret.txt"),
        format!("dsh-file:{id}/2"),
        format!("dsh-file:{id}/01"),
    ] {
        for method in ["OpenFile", "RenderPreview"] {
            let refused = handing.host.call(method, json!({ "url": address })).await;
            let name = refused.as_ref().map_err(CallError::name);
            assert_eq!(name, Err("dshNoFileError"), "{method} {address}");
        }
        let refused = phone
            .refused_get(&format!("/files?url={}", in_query(&address)))
            .await;
        assert_eq!(refused, (404, "dshNoFileError".into()), "{address}");
    }
    let before = phone
        .refused_get(&format!("/files?url={url}&offset=-1"))
        .await;
    assert_eq!(before, (400, "InvalidParamsError".into()));

    // Nor does a link that someone put in the place of a copy, or of its folder.
    let copy = kept.join("1/note.txt");
    fs::remove_file(&copy).unwrap();
    symlink(&secret, &copy).unwrap();
    let gone = (404, "dshNoFileError".into());
    assert_eq!(phone.refused_get(&format!("/files?url={url}")).await, gone);
    fs::remove_dir_all(kept.join("1")).unwrap();
    assert_eq!(phone.refused_get(&format!("/files?url={url}")).await, gone);
    let elsewhere = handing.lab.outside("elsewhere");
    fs::create_dir(&elsewhere).unwrap();
    fs::write(elsewhere.join("note.txt"), "not handed over").unwrap();
    symlink(&elsewhere, kept.join("1")).unwrap();
    assert_eq!(phone.refused_get(&format!("/files?url={url}")).await, gone);
    handing.stop().await;
}

fn in_query(text: &str) -> String {
    text.bytes().map(|byte| format!("%{byte:02X}")).collect()
}

#[tokio::test]
async fn a_document_shows_page_by_page() {
    let mut handing = Handing::of("invitation.pdf").await;
    let phone = paired(&handing.host).await;
    let (url, _) = handing
        .version(1, &pdf(&["Dear neighbours", "Come at ten"]))
        .await;

    let request = json!({ "url": url });
    let first = handing.host.call("RenderPreview", request).await.unwrap();
    let first: RenderPreviewResponse = serde_json::from_value(first).unwrap();
    let second = phone.get(&format!("/previews?url={url}&page=2")).await;
    let second: RenderPreviewResponse = serde_json::from_value(second).unwrap();
    for page in [&first, &second] {
        assert_eq!(page.page_count, 2);
        assert!(page.image.starts_with(b"\x89PNG"));
    }
    assert!(first.image != second.image);

    for page in ["3", "-1"] {
        let refused = phone
            .refused_get(&format!("/previews?url={url}&page={page}"))
            .await;
        assert_eq!(refused, (422, "dshNoPreviewError".into()), "{page}");
    }
    // One that is none, whatever its name says.
    let (broken, _) = handing.version(2, b"not a document").await;
    let refused = phone.refused_get(&format!("/previews?url={broken}")).await;
    assert_eq!(refused, (422, "dshNoPreviewError".into()));
    handing.stop().await;
}

#[tokio::test]
async fn what_is_handed_over_is_a_message_on_the_timeline() {
    let mut handing = Handing::of("note.md").await;
    let (first, told) = handing.version(1, b"Open from ten").await;
    let (second, _) = handing.version(2, b"Open from nine").await;
    assert_ne!(first, second);
    let from: Participant = added(told.metadata.as_ref(), "dsh.participant");
    assert_eq!(from.bot_id, "general");

    let request = json!({ "spaceId": handing.space.id });
    let read = handing
        .host
        .call("ListSpaceTimeline", request)
        .await
        .unwrap();
    let read: ListSpaceTimelineResponse = serde_json::from_value(read).unwrap();
    let said: Vec<_> = read
        .messages
        .iter()
        .map(|message| match message.parts[0].content.as_ref().unwrap() {
            Content::Text(text) | Content::Url(text) => text.as_str(),
            other => panic!("{other:?}"),
        })
        .collect();
    let expected = [
        "ask 1",
        &first,
        "Here it is",
        "ask 2",
        &second,
        "Here is the new one",
    ];
    assert_eq!(said, expected);
    assert_eq!(read.messages[1], told, "the same as it was told");
    handing.stop().await;
}
