const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('team admin interactions and public team rendering', async () => {
  const elements = new Map(), documentEvents = {}, calls = [];
  let document;
  class Element {
    constructor() {
      this.events = {}; this.dataset = {}; this.attributes = {}; this.value = ''; this.files = [];
      this.hidden = false; this.checked = false; this.disabled = false; this.textContent = ''; this.images = [];
      this.classList = {toggle() {}, add() {}, remove() {}, contains() {return false;}};
    }
    set innerHTML(value) {
      this.html = value;
      this.images = [...value.matchAll(/<img[^>]*src="([^"]+)"[^>]*data-team-photo/g)].map(match => {
        const image = new Element(); image.src = match[1]; return image;
      });
    }
    get innerHTML() {return this.html || '';}
    addEventListener(event, callback) {this.events[event] = callback;}
    setAttribute(name, value) {this.attributes[name] = value;}
    focus() {document.activeElement = this;}
    scrollIntoView() {}
    querySelector(selector) {return get(selector);}
    querySelectorAll(selector) {
      if (selector === 'img[data-team-photo]') return this.images;
      if (selector === 'button,input,textarea,select') return [...fields.values(), get('#teamSave'),get('#teamCancel'),get('#teamRefresh')];
      return [];
    }
  }
  const get = selector => {if (!elements.has(selector)) elements.set(selector, new Element()); return elements.get(selector);};
  const fields = new Map(['name','role','department','bio','skills','linkedin','photo','active','removePhoto'].map(name => [name,new Element()]));
  const field = name => fields.get(name);
  const form = get('#teamMemberForm');
  form.elements = {namedItem: field};
  form.reset = () => fields.forEach(input => {input.value = ''; input.checked = false; input.files = [];});
  document = {
    querySelector: get, querySelectorAll: () => [], getElementById: id => get('#' + id),
    addEventListener: (event, callback) => documentEvents[event] = callback,
    dispatchEvent: event => documentEvents[event.type]?.(event)
  };
  let rows = Array.from({length: 5}, (_, i) => ({id: i + 1, name: 'Member ' + (i + 1), role: 'Developer', department: 'Engineering', bio: 'Member bio', photo: '/images/mark.jpeg', skills: ['JavaScript'], linkedin: '', active: true}));
  rows.push({id: 6,name: 'Hidden Member',role: 'Designer',department:'Creative',bio:'Hidden bio',active:false});
  rows[0].name = '<script>Unsafe</script>';
  const storage = new Map();
  class MockFormData {
    constructor(target) {
      this.values = new Map(target === form ? [...fields].map(([key,input]) => [key,input.value]) : []);
    }
    set(key, value) {this.values.set(key,value);}
    delete(key) {this.values.delete(key);}
    get(key) {return this.values.get(key);}
  }
  let confirmResult = false, confirmations = 0, failSave = false;
  const context = {
    document, console, Event, FormData: MockFormData,
    sessionStorage: {getItem: key => storage.get(key),setItem: (key,val) => storage.set(key,val),removeItem: key => storage.delete(key)},
    setTimeout() {},
    URL: {createObjectURL: () => 'blob:test-preview',revokeObjectURL() {}},
    confirm: () => {confirmations++; return confirmResult;},
    fetch: async (url, options = {}) => {
      calls.push({url,options});
      let payload = [], ok = true, status = 200;
      if (url === '/api/team') payload = structuredClone(rows); // Includes hidden row to test renderer's defensive filtering.
      if (url === '/api/admin/team' && !options.method) payload = structuredClone(rows);
      if (url.startsWith('/api/admin/team') && options.method) {
        if (failSave) {ok = false; status = 400; payload = {message:'Validation failed'};}
        else {
          const values = options.body instanceof MockFormData ? Object.fromEntries(options.body.values) : JSON.parse(options.body || '{}');
          if ('active' in values) values.active = values.active === true || values.active === 'true';
          if ('skills' in values) values.skills = values.skills.split(',').map(value => value.trim()).filter(Boolean);
          const id = url.split('/').pop();
          if (options.method === 'POST') rows.push({...values,id:'new-member',photo:'/images/team-placeholder.svg'});
          if (options.method === 'PATCH') Object.assign(rows.find(row => String(row.id) === id),values);
          if (options.method === 'DELETE') rows = rows.filter(row => String(row.id) !== id);
          payload = {message:'Saved member'};
        }
      }
      return {ok,status,json:async () => payload};
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('public/app.js','utf8'),context);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  let publicHTML = get('#teamList').innerHTML;
  assert(publicHTML.includes('&lt;script&gt;Unsafe&lt;/script&gt;'));
  assert(!publicHTML.includes('<script>Unsafe'));
  assert(!publicHTML.includes('Hidden Member')); assert(!publicHTML.includes('Member 5'));
  assert(publicHTML.includes('Engineering')); assert(publicHTML.includes('See More'));
  get('#teamMoreBtn').events.click();
  assert(get('#teamList').innerHTML.includes('Member 5'));
  assert(get('#teamList').innerHTML.includes('See Less'));
  const profile = get('#teamList').images[0]; profile.events.error();
  assert.equal(profile.src,'/images/team-placeholder.svg');

  vm.runInContext(fs.readFileSync('public/team-admin.js','utf8'),context);
  assert(!calls.some(call => call.url === '/api/admin/team'), 'Visitors must not load management data');
  vm.runInContext('adminToken="test-token"',context);
  document.dispatchEvent(new Event('admin:signed-in')); await flush();
  assert(get('#adminTeamList').innerHTML.includes('Hidden Member'));
  assert(get('#adminTeamList').innerHTML.includes('Hidden from website'));
  assert(!get('#adminTeamList').innerHTML.includes('<script>Unsafe'));

  async function action(name,id) {
    const button = new Element(); button.dataset = {teamAction:name,teamId:String(id)};
    await get('#adminTeamList').events.click({target:{closest:() => button}});
  }
  await action('edit',2);
  assert.equal(field('name').value,'Member 2');
  assert.equal(field('skills').value,'JavaScript');
  assert.equal(get('#teamFormHeading').textContent,'Edit team member');
  field('name').value = 'Edited Member';
  failSave = true;
  await form.events.submit({preventDefault() {}});
  assert.equal(field('name').value,'Edited Member', 'Failure must preserve entered values');
  assert.equal(get('#teamFormMessage').textContent,'Validation failed');
  assert.equal(get('#teamSave').disabled,false);
  failSave = false;
  await form.events.submit({preventDefault() {}});
  assert.equal(rows.find(row => row.id === 2).name,'Edited Member');
  assert(get('#teamList').innerHTML.includes('Edited Member'));
  assert.equal(get('#teamFormHeading').textContent,'Add team member');
  assert(get('#teamCancel').hidden);

  field('name').value='Added Member'; field('role').value='Manager'; field('department').value='Operations'; field('bio').value='New bio'; field('active').checked=true;
  await form.events.submit({preventDefault() {}});
  assert(rows.some(row => row.id === 'new-member'));
  await action('visibility','new-member');
  assert.equal(rows.find(row => row.id === 'new-member').active,false);
  assert(!get('#teamList').innerHTML.includes('Added Member'));
  await action('visibility','new-member');
  assert.equal(rows.find(row => row.id === 'new-member').active,true);
  const deletesBefore = calls.filter(call => call.options.method === 'DELETE').length;
  await action('delete','new-member');
  assert.equal(confirmations,1);
  assert.equal(calls.filter(call => call.options.method === 'DELETE').length,deletesBefore);
  confirmResult=true; await action('delete','new-member');
  assert(!rows.some(row => row.id === 'new-member'));
  assert.equal(confirmations,2);

  field('photo').files = [{type:'image/svg+xml',size:100}];
  field('photo').events.change();
  assert.equal(field('photo').value,''); assert(get('#teamFormMessage').textContent.includes('JPG'));
  field('photo').files = [{type:'image/png',size:100}];
  field('photo').events.change(); assert.equal(get('#teamPhotoPreview').src,'blob:test-preview');
  field('removePhoto').checked = true; field('removePhoto').events.change();
  assert.equal(get('#teamPhotoPreview').src,'/images/team-placeholder.svg');
  get('#teamCancel').events.click(); assert.equal(field('name').value,'');
  vm.runInContext('adminToken=""',context); document.dispatchEvent(new Event('admin:signed-out'));
  assert(get('#adminTeamList').innerHTML.includes('Sign in'));
  assert.equal(field('name').value,'');
});
