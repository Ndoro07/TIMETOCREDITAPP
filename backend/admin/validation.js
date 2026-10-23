const { AccessError, validId } = require('../auth/authorization');
const ROLES = ['Library User','Volunteer','Operator'];
const fail = (message) => { throw new AccessError(message,400); };
function fields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('A JSON object is required.');
  if (Object.keys(body).some((key) => !allowed.includes(key))) fail('This request contains fields you cannot change.');
}
function text(body,key,max,{ optional = false } = {}) {
  if (optional && (body[key] === undefined || body[key] === null || body[key] === '')) return null;
  if (typeof body[key] !== 'string') fail(`${key.replace(/_/g,' ')} is required.`);
  const value = body[key].trim();
  if (!value || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) fail(`${key.replace(/_/g,' ')} must contain 1–${max} valid characters.`);
  return value;
}
function id(value) { const result = validId(value); if (!result) fail('Choose a valid record.'); return result; }
function email(body,key,max) { const value = text(body,key,max); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail('Enter a valid email address.'); return value; }
function phone(body,key,max) { const value = text(body,key,max); if (!/^[+\d][\d ()-]*$/.test(value) || value.replace(/\D/g,'').length < 7) fail('Enter a valid phone number.'); return value; }
function password(body) {
  if (typeof body.password !== 'string' || body.password.length < 12 || Buffer.byteLength(body.password,'utf8') > 72 || !/[A-Za-z]/.test(body.password) || !/\d/.test(body.password)) fail('Use a password of at least 12 characters with a letter and a number, up to 72 UTF-8 bytes.');
  if (body.password !== body.confirm_password) fail('Passwords do not match.');
  return body.password;
}
const PERSONAL = ['first_name','last_name','username','email','phone','location_id','street'];
function personal(body, extra = []) {
  fields(body,[...PERSONAL,...extra]);
  const username = text(body,'username',50);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,49}$/.test(username)) fail('Username must be 3–50 letters, numbers, dots, underscores or hyphens.');
  return { first_name: text(body,'first_name',100),last_name: text(body,'last_name',100),username,
    email: email(body,'email',100),phone: phone(body,'phone',15),location_id: id(body.location_id),street: text(body,'street',50) };
}
function newPerson(body) {
  const result = personal(body,['role','password','confirm_password']);
  if (!ROLES.includes(body.role)) fail('Choose Library User, Volunteer or Librarian.');
  return { ...result, role: body.role, password: password(body) };
}
function library(body) {
  fields(body,['library_name','contact_no','email','street','location_id']);
  return { library_name: text(body,'library_name',100),contact_no: phone(body,'contact_no',10),email: email(body,'email',50),street: text(body,'street',50),location_id: id(body.location_id) };
}
const REFERENCES = {
  cities: { table: 'Cities',key: 'city_id',name: 'city_name',length: 50 },
  locations: { table: 'Locations',key: 'location_id',name: 'location_name',length: 50 },
  categories: { table: 'Service_categories',key: 'category_id',name: 'category_name',length: 155 },
};
function reference(resource,body) {
  const spec = REFERENCES[resource]; if (!spec) fail('Unknown shared reference type.');
  fields(body,[spec.name,...(resource === 'locations' ? ['city_id'] : []),...(resource === 'categories' ? ['description'] : [])]);
  const result = { [spec.name]: text(body,spec.name,spec.length) };
  if (resource === 'locations') result.city_id = id(body.city_id);
  if (resource === 'categories') result.description = text(body,'description',1050,{optional:true});
  return result;
}
module.exports = { ROLES, REFERENCES, fields, text, id, email, personal, newPerson, library, reference, password };
