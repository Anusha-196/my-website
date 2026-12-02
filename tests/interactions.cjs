// Lightweight interaction tests. Network writes are mocked; production data is untouched.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('public/app.js', 'utf8');

class Element {
  constructor() {
    this.events = {}; this.attributes = {}; this.dataset = {};
    this.isConnected = true; this.inert = false; this.value = ''; this.textContent = '';
    this.classes = new Set(); this.options = [];
    this.classList = {
      contains: name => this.classes.has(name),
      add: name => this.classes.add(name), remove: name => this.classes.delete(name),
      toggle: (name, force) => {
        const add = force === undefined ? !this.classes.has(name) : force;
        add ? this.classes.add(name) : this.classes.delete(name);
        return add;
      }
    };
  }
  addEventListener(name, callback) { this.events[name] = callback; }
  setAttribute(name, value) { this.attributes[name] = value; }
  focus() { document.activeElement = this; }
  querySelector(selector) { return elements[selector] ||= new Element(); }
  querySelectorAll() { return []; }
  remove() { this.isConnected = false; }
}
const elements = {};
const document = {
  activeElement: new Element(),
  body: {children: [new Element()], style: {overflow: ''}, appendChild(el) {el.isConnected = true;}},
  querySelector: selector => elements[selector] ||= new Element(),
  querySelectorAll: selector => selector === '#mainNav a' ? [navLink] : [],
  createElement: () => new Element(),
  getElementById: id => document.querySelector('#' + id)
};
const navLink = new Element();
const storage = new Map([['selectedService', 'Application Development']]);
document.querySelector('#serviceSelect').options = [{value: 'Application Development'}];
let failApplication = false;
const calls = [], timers = [];
class FormDataMock { constructor(form) { this.form = form; } }
FormDataMock.prototype.entries = function () {return Object.entries(this.form.values || {});};
const context = {
  document, console, FormData: FormDataMock,
  sessionStorage: {getItem: key => storage.get(key) || null, setItem: (key, v) => storage.set(key, v), removeItem: key => storage.delete(key)},
  setTimeout: callback => timers.push(callback),
  fetch: async (url, options) => {
    calls.push({url, options});
    if (url === '/api/enquiries') return {ok: true, json: async () => ({message: 'Enquiry received'})};
    if (url === '/api/applications') return {ok: !failApplication, json: async () => ({message: failApplication ? 'Upload rejected' : 'Application received'})};
    return {ok: true, json: async () => []};
  }
};
vm.createContext(context);

(async () => {
  vm.runInContext(source, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.querySelector('#serviceSelect').value, 'Application Development');
  assert(!storage.has('selectedService'));
  const toggle = document.querySelector('#menuToggle'), nav = document.querySelector('#mainNav');
  toggle.events.click();
  assert(nav.classes.has('open')); assert.equal(toggle.attributes['aria-expanded'], 'true');
  navLink.events.click(); assert(!nav.classes.has('open'));
  toggle.events.click(); nav.events.keydown({key: 'Escape'});
  assert(!nav.classes.has('open')); assert.equal(document.activeElement, toggle);
  assert(calls.some(call => call.url === '/api/jobs'));
  assert(calls.some(call => call.url === '/api/team'));
  const enquiry = document.querySelector('#enquiryForm');
  enquiry.values = {name: 'Test Applicant', email: 'applicant@example.com', details: 'Project enquiry'};
  document.querySelector('[name="consent"]').checked = true;
  let enquiryResets = 0; enquiry.reset = () => enquiryResets++;
  await enquiry.events.submit({preventDefault() {}, currentTarget: enquiry});
  const enquiryRequest = calls.find(call => call.url === '/api/enquiries');
  assert.equal(enquiryRequest.options.method, 'POST');
  assert.deepEqual(JSON.parse(enquiryRequest.options.body), {...enquiry.values, consent: true});
  assert.equal(enquiryResets, 1);
  assert.equal(document.querySelector('#enquiryMessage').textContent, 'Enquiry received');

  let overlay;
  document.createElement = () => overlay = new Element();
  context.openApply('Developer "<QA>"');
  const html = overlay.innerHTML;
  const names = [...html.matchAll(/name="([^"]+)"/g)].map(match => match[1]).sort();
  assert.deepEqual(names, ['name','email','phone','city','role','education','experience','workMode','skills','availability','portfolio','resume','message','consent'].sort());
  assert.equal((html.match(/<input[^>]*\brequired\b/g) || []).length, 8);
  assert(html.includes('maxlength="120"')); assert(html.includes('accept=".pdf,.doc,.docx"'));
  assert(html.includes('type="email"')); assert(html.includes('type="url"'));
  assert(html.includes('&quot;&lt;QA&gt;&quot;')); assert(html.includes('0&ndash;1 year'));
  assert(document.body.children[0].inert); assert.equal(document.body.style.overflow, 'hidden');
  const form = document.querySelector('#applyForm'), button = document.querySelector('.full-button');
  let resets = 0; form.reset = () => resets++;
  failApplication = true;
  await form.events.submit({preventDefault() {}, currentTarget: form});
  assert.equal(resets, 0); assert.equal(button.disabled, false);
  assert.equal(document.querySelector('#applyMessage').textContent, 'Upload rejected');
  assert(document.querySelector('#applyMessage').classes.has('error'));
  const request = calls.find(call => call.url === '/api/applications');
  assert.equal(request.options.method, 'POST'); assert(request.options.body instanceof FormDataMock);
  assert.equal(request.options.body.form, form);
  failApplication = false;
  await form.events.submit({preventDefault() {}, currentTarget: form});
  assert.equal(resets, 1); assert.equal(document.querySelector('#applyMessage').textContent, 'Application received');
  assert(!document.querySelector('#applyMessage').classes.has('error'));
  overlay.events.keydown({key: 'Escape', preventDefault() {}});
  assert(!overlay.isConnected); assert(!document.body.children[0].inert);
  assert.equal(document.body.style.overflow, ''); assert.equal(document.activeElement, toggle);
  // A pending success timer must not undo a later modal's scroll lock.
  context.openApply('Designer'); timers[timers.length - 1]();
  assert.equal(document.body.style.overflow, 'hidden');
  overlay.events.click({target: overlay}); assert.equal(document.body.style.overflow, '');
  for (const page of fs.readdirSync('public').filter(name => name.endsWith('.html'))) {
    const html = fs.readFileSync('public/' + page, 'utf8');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
    if (page === 'project-details.html') {
      for (const [key, expected] of [['web','Website & Digital Solutions'], ['marketing','Local Business Visibility'], ['gis','Mapping Workflows'], ['unknown','Website & Digital Solutions']]) {
        const projectContext = vm.createContext({document, URLSearchParams, window: {location: {search: '?project=' + key}}});
        document.querySelector('#features').appendChild = () => {};
        scripts.forEach(script => vm.runInContext(script, projectContext));
        assert.equal(document.querySelector('#title').textContent, expected);
      }
    } else if (scripts.length) {
      const serviceContext = vm.createContext({...context});
      scripts.forEach(script => vm.runInContext(script, serviceContext));
      toggle.events.click(); assert(nav.classes.has('open'), page);
      nav.events.keydown({key: 'Escape'}); assert(!nav.classes.has('open'), page);
      assert.equal(toggle.attributes['aria-expanded'], 'false', page);
    }
  }
  console.log('PASS: homepage/service navigation, project variants, service selection, enquiries, public data loads, application validation attributes, submission success/error, and modal cleanup.');
})().catch(error => {console.error(error); process.exitCode = 1;});
