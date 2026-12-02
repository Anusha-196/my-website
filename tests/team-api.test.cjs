const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const jwt = require('jsonwebtoken');

test('persistent, authenticated team management and image lifecycle', async t => {
  const runtimeParent = path.resolve(__dirname, '../.test-runtime');
  fs.mkdirSync(runtimeParent, {recursive: true});
  const runtime = fs.mkdtempSync(path.join(runtimeParent, 'team-'));
  const data = path.join(runtime, 'data'), uploads = path.join(runtime, 'uploads');
  fs.mkdirSync(data); fs.mkdirSync(uploads);
  const original = fs.readFileSync(path.join(__dirname, '../data/team.json'));
  fs.writeFileSync(path.join(data, 'team.json'), JSON.stringify([{id: 1, name: 'Legacy Member', role: 'Developer', photo: '/images/mark.jpeg', skills: ['JavaScript'], bio: 'Existing bio'}]));
  process.env.DATA_DIR = data; process.env.UPLOADS_DIR = uploads;
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.ADMIN_EMAIL = 'team-test@example.com'; process.env.ADMIN_PASSWORD = crypto.randomBytes(24).toString('hex');
  process.env.NODE_ENV = 'test';
  let server, base, token, memberId, firstPhoto;
  async function start() {
    delete require.cache[require.resolve('../server')];
    server = require('../server').listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  }
  async function stop() { if (server) {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));} }
  async function request(url, {method = 'GET', body, authenticated = true, bearer = token} = {}) {
    const headers = authenticated ? {Authorization: `Bearer ${bearer}`} : {};
    if (body && !(body instanceof FormData)) {headers['Content-Type'] = 'application/json'; body = JSON.stringify(body);}
    const response = await fetch(base + url, {method, body, headers});
    return {status: response.status, headers: response.headers, data: await response.json()};
  }
  const input = {name: 'New Member', role: 'Designer', department: 'Creative', bio: 'A short team biography.', skills: 'Design, Research'};
  const photoPath = value => path.join(uploads, 'team', path.basename(value));
  function multipart(values = input, bytes, filename = 'portrait.png', type = 'image/png') {
    const body = new FormData();
    Object.entries(values).forEach(([key, value]) => body.set(key, String(value)));
    if (bytes) body.set('photo', new Blob([bytes], {type}), filename);
    return body;
  }
  try {
    await start();
    await t.test('all admin operations require a valid admin token before upload handling', async () => {
      for (const [method, url] of [['GET','/api/admin/team'], ['POST','/api/admin/team'], ['PATCH','/api/admin/team/1'], ['DELETE','/api/admin/team/1']]) {
        assert.equal((await request(url, {method, authenticated: false})).status, 401);
      }
      const userToken = jwt.sign({role: 'visitor'}, process.env.JWT_SECRET);
      assert.equal((await request('/api/admin/team', {bearer: userToken})).status, 401);
      const expired = jwt.sign({role: 'admin'}, process.env.JWT_SECRET, {expiresIn: -1});
      assert.equal((await request('/api/admin/team', {bearer: expired})).status, 401);
      assert.equal((await request('/api/admin/login', {method: 'POST', authenticated: false, body: {email: process.env.ADMIN_EMAIL, password: 'incorrect'}})).status, 401);
      const login = await request('/api/admin/login', {method: 'POST', authenticated: false, body: {email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD}});
      assert.equal(login.status, 200); token = login.data.token;
    });
    await t.test('legacy numeric IDs remain editable; public data excludes management state', async () => {
      const publicTeam = await request('/api/team', {authenticated: false});
      assert.equal(publicTeam.status, 200); assert.equal(publicTeam.data.length, 1);
      assert(!('active' in publicTeam.data[0]));
      assert.equal(publicTeam.headers.get('cache-control'), 'no-store');
      const update = await request('/api/admin/team/1', {method: 'PATCH', body: {department: 'Engineering'}});
      assert.equal(update.status, 200); assert.equal(update.data.item.id, 1);
      assert.deepEqual(update.data.item.skills, ['JavaScript']);
      assert.equal(update.data.item.photo, '/images/mark.jpeg');
    });
    await t.test('add member with optional LinkedIn/photo omitted and persist it on disk', async () => {
      const created = await request('/api/admin/team', {method: 'POST', body: multipart()});
      assert.equal(created.status, 201, JSON.stringify(created.data));
      memberId = created.data.item.id;
      assert.equal(created.data.item.photo, '/images/team-placeholder.svg');
      assert.equal(created.data.item.active, true);
      assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'team.json'))).length, 2);
    });
    await t.test('edit details and skills; hide/show changes public results without deleting data', async () => {
      const edited = await request('/api/admin/team/' + memberId, {method: 'PATCH', body: {...input, name: 'Updated Member', linkedin: 'https://www.linkedin.com/in/team-test/', skills: 'UX, UI'}});
      assert.equal(edited.status, 200); assert.equal(edited.data.item.name, 'Updated Member');
      assert.deepEqual(edited.data.item.skills, ['UX', 'UI']);
      assert.equal((await request('/api/admin/team/' + memberId, {method: 'PATCH', body: {active: false}})).status, 200);
      assert(!(await request('/api/team', {authenticated: false})).data.some(member => member.id === memberId));
      assert.equal((await request('/api/admin/team')).data.length, 2);
      await request('/api/admin/team/' + memberId, {method: 'PATCH', body: {active: true}});
      assert((await request('/api/team', {authenticated: false})).data.some(member => member.id === memberId));
    });
    await t.test('validate uploads by decoding and re-encoding; replacement removes only owned images', async () => {
      const png = await sharp({create: {width: 1200, height: 900, channels: 3, background: '#078bce'}}).png().toBuffer();
      const update = await request('/api/admin/team/' + memberId, {method: 'PATCH', body: multipart({}, png)});
      assert.equal(update.status, 200, JSON.stringify(update.data)); firstPhoto = update.data.item.photo;
      assert(firstPhoto.startsWith('/team-photos/')); assert(fs.existsSync(photoPath(firstPhoto)));
      const metadata = await sharp(fs.readFileSync(photoPath(firstPhoto))).metadata();
      assert.equal(metadata.format, 'webp'); assert(metadata.width <= 600 && metadata.height <= 600);
      const imageResponse = await fetch(base + firstPhoto); assert.equal(imageResponse.status, 200); assert.match(imageResponse.headers.get('content-type'), /image\/webp/); await imageResponse.arrayBuffer();
      const jpeg = await sharp(png).jpeg().toBuffer();
      const replaced = await request('/api/admin/team/' + memberId, {method: 'PATCH', body: multipart({}, jpeg, 'new.jpg', 'image/jpeg')});
      assert.equal(replaced.status, 200); assert(!fs.existsSync(photoPath(firstPhoto)));
      firstPhoto = replaced.data.item.photo;
      const legacy = await request('/api/admin/team/1', {method: 'PATCH', body: {removePhoto: true}});
      assert.equal(legacy.status, 200); assert(fs.existsSync(path.join(__dirname, '../public/images/mark.jpeg')));
    });
    await t.test('invalid fields and corrupt/mismatched/oversize uploads do not modify records or leave files', async () => {
      const before = fs.readFileSync(path.join(data, 'team.json'), 'utf8');
      const filesBefore = fs.readdirSync(path.join(uploads, 'team'));
      for (const body of [{name: ''}, {name: 'x'.repeat(121)}, {linkedin: 'javascript:alert(1)'}, {linkedin: 'https://linkedin.com.evil.example/in/test'}, {active: 'yes'}, {name: ['duplicate', 'field']}]) {
        assert.equal((await request('/api/admin/team/' + memberId, {method: 'PATCH', body})).status, 400);
      }
      const png = await sharp({create: {width: 2, height: 2, channels: 3, background: 'red'}}).png().toBuffer();
      const tooManyPixels = await sharp({create: {width: 5000, height: 4001, channels: 3, background: 'red'}}).png().toBuffer();
      for (const [bytes, filename, type] of [[Buffer.from('not an image'), 'fake.jpg','image/jpeg'], [png,'mismatch.jpg','image/jpeg'], [png.subarray(0,40),'truncated.png','image/png'], [tooManyPixels,'dimensions.png','image/png'], [Buffer.from('<svg/>'),'image.svg','image/svg+xml'], [Buffer.alloc(5*1024*1024+1), 'large.png','image/png']]) {
        assert.equal((await request('/api/admin/team/' + memberId, {method: 'PATCH', body: multipart({}, bytes, filename, type)})).status, 400);
      }
      assert.equal(fs.readFileSync(path.join(data, 'team.json'), 'utf8'), before);
      assert.deepEqual(fs.readdirSync(path.join(uploads, 'team')), filesBefore);
    });
    await t.test('records and visibility survive a server restart', async () => {
      await request('/api/admin/team/' + memberId, {method: 'PATCH', body: {active: false}});
      await stop(); await start();
      const stored = (await request('/api/admin/team')).data.find(member => member.id === memberId);
      assert.equal(stored.name, 'Updated Member'); assert.equal(stored.active, false);
      assert.equal(stored.photo, firstPhoto);
      assert(!(await request('/api/team', {authenticated: false})).data.some(member => member.id === memberId));
    });
    await t.test('photo removal uses fallback, delete removes record/photo, missing IDs return 404', async () => {
      const removed = await request('/api/admin/team/' + memberId, {method: 'PATCH', body: {removePhoto: true}});
      assert.equal(removed.status, 200); assert.equal(removed.data.item.photo, '/images/team-placeholder.svg');
      assert(!fs.existsSync(photoPath(firstPhoto)));
      const png = await sharp({create: {width: 2, height: 2, channels: 3, background: 'red'}}).png().toBuffer();
      const updated = await request('/api/admin/team/' + memberId, {method: 'PATCH', body: multipart({}, png)});
      const ownedPhoto = updated.data.item.photo;
      assert.equal((await request('/api/admin/team/' + memberId, {method: 'DELETE'})).status, 200);
      assert(!fs.existsSync(photoPath(ownedPhoto)));
      assert.equal((await request('/api/admin/team')).data.length, 1);
      for (const method of ['PATCH','DELETE']) assert.equal((await request('/api/admin/team/missing', {method, body: method === 'PATCH' ? {active: true} : undefined})).status, 404);
    });
    await t.test('team data corruption fails safely without overwriting it', async () => {
      fs.writeFileSync(path.join(data, 'team.json'), '{invalid');
      assert.equal((await request('/api/admin/team', {method: 'POST', body: input})).status, 500);
      assert.equal(fs.readFileSync(path.join(data, 'team.json'), 'utf8'), '{invalid');
    });
    assert.deepEqual(fs.readFileSync(path.join(__dirname, '../data/team.json')), original, 'Real team data must remain untouched');
  } finally {
    await stop();
    // Restrict recursive test cleanup to the verified workspace test directory.
    assert(path.resolve(runtime).startsWith(runtimeParent + path.sep));
    fs.rmSync(runtime, {recursive: true, force: true});
  }
});
