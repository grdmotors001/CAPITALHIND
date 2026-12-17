// Database value -> name on screen. Old values (active, suit_filed...) stay as they are.
export const CASE_STATUS = [
  ['active', 'Running'], ['hold', 'Hold'], ['theft', 'Theft'], ['recovery', 'Recovery'], ['suit_filed', 'Legal'],
  ['closed', 'Closed'], ['written_off', 'Write Off'], ['settled', 'Settled'], ['termination', 'Termination'],
  ['vehicle_seized', 'In Stock'], ['rejected', 'Rejected'],
];
export const caseStatusLabel = (v) => CASE_STATUS.find(([k]) => k === (v || 'active'))?.[1] || v;
