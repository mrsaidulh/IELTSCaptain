// The skills of a practice test, and the usual band for a number of correct answers out of 40.
// The real table changes a little with each test, so this band is an estimate. Used by the server too.
const L = [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1], [0, 0]];
const RA = [[39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5], [2, 2], [1, 1], [0, 0]];
const RG = [[40, 9], [39, 8.5], [37, 8], [36, 7.5], [34, 7], [32, 6.5], [30, 6], [27, 5.5], [23, 5], [19, 4.5], [15, 4], [12, 3.5], [9, 3], [6, 2.5], [2, 2], [1, 1], [0, 0]];
export const SKILLS = {
  'reading-ac': { name: 'Reading (Academic)', table: RA },
  'reading-gt': { name: 'Reading (General Training)', table: RG },
  listening: { name: 'Listening', table: L },
  writing: { name: 'Writing' },
  speaking: { name: 'Speaking' },
  overall: { name: 'Overall band' },
};
export const isCorrect = (n) => Number.isInteger(n) && n >= 0 && n <= 40;
export const isBand = (n) => Number.isInteger(n * 2) && n >= 0 && n <= 9;
export const bandOf = (skill, correct) => SKILLS[skill].table.find(([from]) => correct >= from)[1];
