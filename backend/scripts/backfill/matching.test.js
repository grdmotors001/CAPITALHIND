import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from './matching.js';

const app = (id, no) => ({ id, application_no: no });
const rec = (o) => ({ src_table: 't', src_id: o.key, applications: [], ...o });

const data = [
  // Aslam: first Guarantor (Aligarh), later Borrower (Delhi, new mobile) -> one person, 2 KYC
  rec({ key: 'G:1', role: 'G', name: 'ASLAM KHAN', pan: 'CCCCC3333C', aadhaar: '333333333333', mobile: '9811111111', address: 'Aligarh', applications: [app(1, 'CHFD10004')] }),
  rec({ key: 'B:9', role: 'B', name: 'Mohd Aslam Khan', pan: 'ccccc3333c', aadhaar: '333333333333', mobile: '9822222222', address: 'Delhi', applications: [app(2, 'CHFD16200')] }),
  // Ramesh, Sunita: different people
  rec({ key: 'B:1', role: 'B', name: 'RAMESH', pan: 'AAAAA1111A', aadhaar: '111111111111', mobile: '9700000001', address: 'Noida', applications: [app(1, 'CHFD10004')] }),
  rec({ key: 'C:1', role: 'C', name: 'SUNITA', pan: 'BBBBB2222B', aadhaar: '222222222222', mobile: '9700000002', address: 'Noida', applications: [app(1, 'CHFD10004')] }),
  // Conflict: same PAN, different Aadhaar
  rec({ key: 'B:20', role: 'B', name: 'VIKAS', pan: 'DDDDD4444D', aadhaar: '444444444441', applications: [app(3, 'X3')] }),
  rec({ key: 'G:20', role: 'G', name: 'VIKAS', pan: 'DDDDD4444D', aadhaar: '444444444442', applications: [app(4, 'X4')] }),
  // Same PAN, completely different name
  rec({ key: 'B:30', role: 'B', name: 'SURESH GUPTA', pan: 'EEEEE5555E', applications: [app(5, 'X5')] }),
  rec({ key: 'G:30', role: 'G', name: 'FARHAN ALI', pan: 'EEEEE5555E', applications: [app(6, 'X6')] }),
  // Without ID, mobile + name matches Aslam
  rec({ key: 'G:40', role: 'G', name: 'ASLAM', mobile: '98 2222 2222', address: 'delhi', applications: [app(7, 'X7')] }),
  // Last4 only (not decrypted): same PAN, different last4 -> conflict
  rec({ key: 'B:50', role: 'B', name: 'NEHA', pan: 'FFFFF6666F', aadhaar_masked: 'XXXX XXXX 1111', applications: [app(8, 'X8')] }),
  rec({ key: 'C:50', role: 'C', name: 'NEHA', pan: 'FFFFF6666F', aadhaar_masked: 'XXXX XXXX 2222', applications: [app(9, 'X9')] }),
  // Wrong PAN
  rec({ key: 'B:60', role: 'B', name: 'TEST', pan: 'abc', aadhaar: '666666666666', applications: [app(10, 'X10')] }),
];

test('matching', () => {
  const r = buildReport(data);
  const by = (st) => r.clusters.filter((c) => c.status === st);
  const aslam = r.clusters.find((c) => c.pans.includes('CCCCC3333C'));

  assert.equal(aslam.status, 'AUTO_MERGE');
  assert.equal(aslam.records.length, 2);
  assert.deepEqual(Object.keys(aslam.roles).sort(), ['B', 'G']);
  assert.equal(aslam.kycVersions, 2);
  assert.equal(aslam.links.length, 2);

  assert.equal(by('CONFLICT').length, 2);        // Vikas + Neha
  assert.equal(by('REVIEW_NAME').length, 1);     // Suresh/Farhan
  assert.equal(r.noId.length, 1);
  assert.deepEqual(r.noId[0].suggestions, [aslam.id]);
  assert.equal(r.invalidPan.length, 1);
  assert.equal(r.summary.people_in_multiple_roles, 1);
  assert.equal(r.summary.total_records, 12);
});
