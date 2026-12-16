const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { installNextServerCliBoundary } = require('./register-next-server-cli.ts');
const boundary = installNextServerCliBoundary();
const { writePublicMeetingRuntimeArtifacts } = require(path.join(process.cwd(), 'lib/public-meetings/runtime-artifacts.ts'));
const { getPublicMeetingAdminDashboard } = require(path.join(process.cwd(), 'lib/public-meetings/public.ts'));
const { getMeetingVotingCards } = require(path.join(process.cwd(), 'lib/public-meetings/voting-cards.ts'));
const { getPublicMeetingItems } = require(path.join(process.cwd(), 'lib/public-meetings/public-record-eligibility.ts'));
const { getPublicCivicCaseAdminQueue } = require(path.join(process.cwd(), 'lib/public-cases/public-civic-cases.ts'));
process.chdir(process.argv[2]);
(async () => {
  const input = JSON.parse(fs.readFileSync('inputs.json', 'utf8'));
  await writePublicMeetingRuntimeArtifacts(input);
  const base = 'data/generated/';
  assert.equal(fs.existsSync(base + 'public-meeting-items.json'), false);
  assert.equal(fs.existsSync(base + 'public-meeting-voting-cards.json'), false);
  const workerManifests = ['public-meeting-source-documents.json', 'public-meeting-document-cache-index.json', 'public-meeting-document-text.json'];
  for (const name of workerManifests) fs.writeFileSync(base + name, JSON.stringify({ records: [{ meetingId: 'meeting-public', sourceUrl: input.items[0].source_url }] }));
  const dashboardWithWorkerManifests = await getPublicMeetingAdminDashboard();
  const cardsWithWorkerManifests = await getMeetingVotingCards();
  for (const name of workerManifests) fs.unlinkSync(base + name);
  let dashboard = await getPublicMeetingAdminDashboard();
  let cards = await getMeetingVotingCards();
  assert.deepEqual(dashboard, dashboardWithWorkerManifests, 'Public meeting readers must not depend on detailed worker manifests');
  assert.deepEqual(cards, cardsWithWorkerManifests, 'Voting questions must survive without detailed worker manifests');
  assert.equal(dashboard.meetings[0].id, 'meeting-public');
  assert.deepEqual(dashboard.meetingItems.map(x => x.id), ['item-public']);
  assert.equal(dashboard.meetingItems[0].source_text.length <= 1200, true);
  assert.equal(dashboard.meetingItems[0].cached_text_path, null);
  assert.equal(dashboard.meetingItems[0].source_local_path, undefined);
  assert.equal(dashboard.meetings[0].agenda_url, input.items[0].source_url);
  assert.deepEqual(dashboard.meetings[0].source_urls, [input.items[0].source_url]);
  assert.equal(dashboard.meetingItems[0].source_url, input.items[0].source_url);
  assert.equal(dashboard.meetingItems[0].source_page, 2);
  assert.equal(cards.cards[0].source_url, input.items[0].source_url);
  assert.equal(cards.cards[0].topic_item_id, dashboard.meetingItems[0].id);
  assert.equal(cards.cards[0].meeting_id, dashboard.meetings[0].id);
  assert.deepEqual(cards.cards.map(x => x.id), ['card-public']);
  assert.ok(Array.isArray(cards.cards[0].source_snippets));
  assert.ok(Array.isArray(cards.cards[0].related_official_actions));
  assert.ok(cards.cards[0].created_at);
  assert.deepEqual(getPublicMeetingItems(input.items).map(x => x.id), dashboard.meetingItems.map(x => x.id));
  // Old compact bundles may predate the public gate; fallback still filters them.
  fs.writeFileSync(base + 'voting-cards-runtime.json', JSON.stringify([{ ...input.votingCards[0], source_snippets: undefined, related_official_actions: undefined, created_at: undefined }, input.votingCards[1]]));
  cards = await getMeetingVotingCards();
  assert.deepEqual(cards.cards.map(x => x.id), ['card-public']);
  assert.deepEqual(cards.cards[0].source_snippets, []);
  assert.deepEqual(cards.cards[0].related_official_actions, []);
  assert.equal(cards.cards[0].created_at, cards.cards[0].updated_at);
  // Full files preserve the administrator's complete review queue.
  fs.writeFileSync(base + 'public-meeting-items.json', JSON.stringify(input.items));
  fs.writeFileSync(base + 'public-meeting-voting-cards.json', JSON.stringify(input.votingCards));
  dashboard = await getPublicMeetingAdminDashboard();
  cards = await getMeetingVotingCards();
  assert.equal(dashboard.meetingItems.length, 3);
  assert.equal(cards.allCards.length, 2);
  fs.writeFileSync(base + 'public-meeting-items.json', '[]');
  fs.writeFileSync(base + 'public-meeting-voting-cards.json', '[]');
  assert.equal((await getPublicMeetingAdminDashboard()).meetingItems.length, 0);
  assert.equal((await getMeetingVotingCards()).cards.length, 0);
  // A verified installed release wins even when older full Git datasets still
  // exist during Next prerendering. Worker files remain available on disk.
  fs.writeFileSync(base + 'public-meetings.json', JSON.stringify([{ ...input.meetings[0], id: 'old-meeting' }]));
  fs.writeFileSync(base + 'public-meeting-items.json', JSON.stringify(input.items));
  fs.writeFileSync(base + 'public-meeting-voting-cards.json', JSON.stringify(input.votingCards));
  fs.writeFileSync(base + 'public-meeting-official-actions.json', JSON.stringify([{ id: 'old-action' }]));
  fs.writeFileSync(base + 'public-civic-cases.json', JSON.stringify([{ id: 'old-case', priority: 'low', confidence_score: 1 }]));
  fs.writeFileSync(base + 'public-cases-runtime.json', JSON.stringify([{ id: 'released-case', priority: 'low', confidence_score: 1 }]));
  fs.writeFileSync(base + 'civic-data-release.json', JSON.stringify({ id: 'a'.repeat(64), createdAt: input.votingCards[0].created_at, sourceCommit: 'b'.repeat(40) }));
  dashboard = await getPublicMeetingAdminDashboard();
  cards = await getMeetingVotingCards();
  assert.deepEqual(dashboard.meetings.map(x => x.id), ['meeting-public']);
  assert.deepEqual(dashboard.meetingItems.map(x => x.id), ['item-public']);
  assert.deepEqual(dashboard.officialActions, []);
  assert.deepEqual(cards.allCards.map(x => x.id), ['card-public']);
  assert.deepEqual((await getPublicCivicCaseAdminQueue()).map(x => x.id), ['released-case']);
  assert.equal(JSON.parse(fs.readFileSync(base + 'public-meeting-items.json', 'utf8')).length, 3);
  fs.writeFileSync(base + 'civic-data-release.json', '{}');
  await assert.rejects(getPublicMeetingAdminDashboard(), /invalid_installed_civic_release_marker/);
  fs.unlinkSync(base + 'civic-data-release.json');
  assert.equal((await getPublicMeetingAdminDashboard()).meetingItems.length, 3);
  // A staff report must come from the current verified agenda. Never trust
  // imported support URLs or carry an older source version into a new item.
  const digest = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
  const agenda = 'https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=2924';
  const staff = 'https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/' + 'a'.repeat(33) + '.pdf';
  const html = '<h3>4.a Park access proposal</h3><a href="' + staff + '">Click Here for Staff Report</a>';
  const original = { ...input.items[0], source_url: agenda, item_number: '4.a', source_document_hash: digest(html),
    parser_status: 'source_excerpt', source_document_type: 'agenda', supporting_documents: [{ label: 'Test', url: 'https://example.org/bad.pdf' }] };
  const meeting = { ...input.meetings[0], agenda_url: agenda };
  const viewer = base + 'public-meeting-document-cache/viewer.html';
  fs.mkdirSync(path.dirname(viewer), { recursive: true });
  fs.writeFileSync(viewer, html);
  fs.writeFileSync(base + 'public-meeting-document-cache-index.json', JSON.stringify({ records: [{
    documentId: 'meeting-source-document-' + digest(agenda), meetingId: meeting.id,
    sourceUrl: agenda, stableLocalPath: viewer, contentHash: digest(html), contentType: 'text/html'
  }] }));
  const publish = (items, meetings = [meeting]) => writePublicMeetingRuntimeArtifacts({ ...input, meetings, items });
  const support = async () => (await getPublicMeetingAdminDashboard()).meetingItems[0].supporting_documents;
  await publish([original]);
  const expected = [{ label: 'Staff report', url: staff }];
  fs.unlinkSync(base + 'public-meeting-items.json');
  assert.deepEqual(await support(), expected, 'Compact public runtime retains only allowlisted verified item links');
  fs.writeFileSync(base + 'public-meeting-items.json', JSON.stringify([original]));
  assert.deepEqual(await support(), expected, 'Full local mode receives the same verified links');
  fs.writeFileSync(base + 'public-meeting-items.json', JSON.stringify([{ ...original, source_document_hash: digest('changed') }]));
  assert.equal(await support(), undefined);
  fs.unlinkSync(base + 'public-meeting-items.json');
  await publish([original, { ...original, id: 'other-item' }]);
  assert.equal(await support(), undefined, 'An ambiguous item number is never enough');
  await publish([original], [meeting, { ...meeting, id: 'other-meeting' }]);
  assert.equal(await support(), undefined, 'An ambiguous meeting is never enough');
  fs.writeFileSync(viewer, html + 'changed');
  await publish([original]);
  assert.equal(await support(), undefined, 'A mismatched parent hash withholds the link');
  console.log('runtime parity passed');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => boundary.deregister());
