//! Store-only ZIP writer (enough for DOCX, ODT and EPUB).
use crate::util::crc32;

#[derive(Default)]
pub struct Zip {
    data: Vec<u8>,
    central: Vec<u8>,
    count: u16,
}

impl Zip {
    pub fn add(&mut self, name: &str, body: impl AsRef<[u8]>) {
        let body = body.as_ref();
        let offset = self.data.len() as u32;
        let mut head = Vec::new();
        for v in [20u16, 0x0800, 0, 0, 0x5A21] {
            head.extend(v.to_le_bytes()); // version, UTF-8 flag, stored, time, date
        }
        head.extend(crc32(body).to_le_bytes());
        head.extend((body.len() as u32).to_le_bytes());
        head.extend((body.len() as u32).to_le_bytes());
        head.extend((name.len() as u16).to_le_bytes());
        head.extend(0u16.to_le_bytes());

        self.data.extend(0x0403_4b50u32.to_le_bytes());
        self.data.extend(&head);
        self.data.extend(name.as_bytes());
        self.data.extend(body);

        self.central.extend(0x0201_4b50u32.to_le_bytes());
        self.central.extend(20u16.to_le_bytes());
        self.central.extend(&head);
        self.central.extend([0u8; 10]); // comment len, disk, int attrs, ext attrs
        self.central.extend(offset.to_le_bytes());
        self.central.extend(name.as_bytes());
        self.count += 1;
    }

    pub fn finish(mut self) -> Vec<u8> {
        let start = self.data.len() as u32;
        let size = self.central.len() as u32;
        self.data.append(&mut self.central);
        self.data.extend(0x0605_4b50u32.to_le_bytes());
        for v in [0, 0, self.count, self.count] {
            self.data.extend(v.to_le_bytes());
        }
        self.data.extend(size.to_le_bytes());
        self.data.extend(start.to_le_bytes());
        self.data.extend(0u16.to_le_bytes());
        self.data
    }
}
