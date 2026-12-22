import test from 'node:test';
import assert from 'node:assert/strict';
import { checkExternalAttachmentFormat } from './lib/external-attachment-format.mjs';

test('社外宛て Office/CSV 原本を止め、PDF は通す', () => {
  assert.deepEqual(checkExternalAttachmentFormat({ recipients: ['customer@example.com'], attachmentNames: ['見積.XLSX'] }), {
    ok: false, blockedAttachments: ['見積.XLSX'], blockedLinks: [],
  });
  assert.equal(checkExternalAttachmentFormat({ recipients: ['customer@example.com'], attachmentNames: ['見積.pdf'] }).ok, true);
});

test('社内宛てなら Office 原本を止めない', () => {
  assert.equal(checkExternalAttachmentFormat({ recipients: { to: ['staff@orgiast.jp'] }, attachmentNames: ['見積.xlsx'] }).ok, true);
});

test('Google 原本リンクを止め、Drive file と Forms は通す', () => {
  const blocked = checkExternalAttachmentFormat({ recipients: ['customer@example.com'], bodyText: 'https://docs.google.com/spreadsheets/d/abc/edit' });
  assert.deepEqual(blocked.blockedLinks, ['https://docs.google.com/spreadsheets/d/abc/edit']);
  assert.equal(checkExternalAttachmentFormat({ recipients: ['customer@example.com'], bodyText: 'https://drive.google.com/file/d/abc/view https://docs.google.com/forms/d/abc/viewform' }).ok, true);
});

test('Bcc の社外宛てと Google Workspace の /a/<domain> 原本リンクも止める', () => {
  const result = checkExternalAttachmentFormat({
    recipients: { to: ['staff@orgiast.jp'], bcc: ['customer@example.com'] },
    bodyText: 'https://docs.google.com/a/example.com/document/d/abc/edit',
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.blockedLinks, ['https://docs.google.com/a/example.com/document/d/abc/edit']);
});
