// The size helper: daily calories from height, weight, age, sex, activity and goal
// (Mifflin-St Jeor × activity, ±500 to lose or gain, never under 1,200), and the
// adult size nearest them.

import {
  adultSizeForCalories,
  dailyCalories,
  feetInchesToCm,
  formatCalories,
  parseAmount,
  poundsToKg,
  restingCalories,
  suggestAdultSize,
  weightGoalFor,
  type Body,
} from '../src/domain/portionEstimate';

// 6'5", 250 lb man, 35.
const bigMan: Body = { heightCm: feetInchesToCm(6, 5), weightKg: poundsToKg(250), age: 35, sex: 'male', activity: 'light', goal: 'maintain' };
// 5'2", 110 lb woman, 35.
const smallWoman: Body = { heightCm: feetInchesToCm(5, 2), weightKg: poundsToKg(110), age: 35, sex: 'female', activity: 'light', goal: 'maintain' };

describe('daily calories', () => {
  it('uses Mifflin-St Jeor for resting calories', () => {
    // 10 × 80 + 6.25 × 180 − 5 × 30 + 5
    expect(restingCalories({ weightKg: 80, heightCm: 180, age: 30, sex: 'male' })).toBe(1780);
    expect(restingCalories({ weightKg: 80, heightCm: 180, age: 30, sex: 'female' })).toBe(1614);
    // Without sex: halfway between.
    expect(restingCalories({ weightKg: 80, heightCm: 180, age: 30 })).toBe(1697);
  });

  it('multiplies by activity and rounds to 50', () => {
    expect(dailyCalories(bigMan)).toBe(3000); // 2,186 × 1.375
    expect(dailyCalories({ ...bigMan, activity: 'sitting' })).toBe(2600); // × 1.2
    expect(dailyCalories({ ...bigMan, activity: 'very' })).toBe(3750); // × 1.725
    expect(dailyCalories(smallWoman)).toBe(1600); // 1,147 × 1.375
  });

  it('takes 500 off to lose and adds 500 to gain, never going under 1,200', () => {
    expect(dailyCalories({ ...bigMan, goal: 'lose' })).toBe(2500);
    expect(dailyCalories({ ...bigMan, goal: 'gain' })).toBe(3500);
    expect(dailyCalories({ ...smallWoman, goal: 'lose' })).toBe(1200); // 1,077 → the floor
  });
});

describe('suggested size', () => {
  it('puts the two adults from the example at opposite ends', () => {
    expect(suggestAdultSize(bigMan)).toEqual({ kind: 'size', calories: 3000, portion: 'xl_adult' });
    expect(suggestAdultSize(smallWoman)).toEqual({ kind: 'size', calories: 1600, portion: 'small_adult' });
  });

  it('moves with activity and goal', () => {
    expect(suggestAdultSize({ ...bigMan, activity: 'sitting' })).toMatchObject({ portion: 'large_adult' });
    expect(suggestAdultSize({ ...bigMan, goal: 'lose' })).toMatchObject({ portion: 'large_adult' });
    expect(suggestAdultSize({ ...smallWoman, activity: 'active', goal: 'gain' })).toMatchObject({ portion: 'large_adult' }); // 1,778 + 500
  });

  it('uses the nearest of 1,500 / 2,000 / 2,500 / 3,000', () => {
    expect(adultSizeForCalories(1200)).toBe('small_adult');
    expect(adultSizeForCalories(1700)).toBe('small_adult');
    expect(adultSizeForCalories(1750)).toBe('adult');
    expect(adultSizeForCalories(2200)).toBe('adult');
    expect(adultSizeForCalories(2250)).toBe('large_adult');
    expect(adultSizeForCalories(2700)).toBe('large_adult');
    expect(adultSizeForCalories(2750)).toBe('xl_adult');
    expect(adultSizeForCalories(4000)).toBe('xl_adult');
  });

  it('waits for height, weight, age and activity', () => {
    expect(suggestAdultSize({ ...bigMan, activity: undefined })).toEqual({ kind: 'incomplete' });
    expect(suggestAdultSize({ ...bigMan, age: undefined })).toEqual({ kind: 'incomplete' });
    expect(suggestAdultSize({ ...bigMan, sex: undefined })).toMatchObject({ kind: 'size' }); // sex is optional
  });

  it('sends under-18s to the kid sizes and questions impossible numbers', () => {
    expect(suggestAdultSize({ ...bigMan, age: 15 })).toEqual({ kind: 'under18' });
    expect(suggestAdultSize({ ...bigMan, age: 0 })).toEqual({ kind: 'range' });
    expect(suggestAdultSize({ ...bigMan, age: 140 })).toEqual({ kind: 'range' });
    expect(suggestAdultSize({ ...bigMan, heightCm: feetInchesToCm(65) })).toEqual({ kind: 'range' }); // 65 ft: inches typed as feet
    expect(suggestAdultSize({ ...bigMan, weightKg: 2 })).toEqual({ kind: 'range' });
  });
});

describe('typing and showing numbers', () => {
  it('reads what people type', () => {
    expect(parseAmount('6')).toBe(6);
    expect(parseAmount(' 72.5 ')).toBe(72.5);
    expect(parseAmount('72,5')).toBe(72.5);
    expect(parseAmount('')).toBeUndefined();
    expect(parseAmount('six')).toBeUndefined();
    expect(parseAmount('-3')).toBeUndefined();
  });

  it('converts feet, inches and pounds', () => {
    expect(feetInchesToCm(6, 5)).toBeCloseTo(195.58);
    expect(feetInchesToCm(6)).toBeCloseTo(182.88);
    expect(poundsToKg(250)).toBeCloseTo(113.4, 1);
  });

  it('writes calories the way each language does', () => {
    expect(formatCalories(3000, 'en')).toBe('3,000');
    expect(formatCalories(12500, 'en')).toBe('12,500');
    expect(formatCalories(950, 'en')).toBe('950');
    expect(formatCalories(3000, 'es')).toBe('3000');
  });

  it('starts from your goal setting', () => {
    expect(weightGoalFor('cut')).toBe('lose');
    expect(weightGoalFor('bulk')).toBe('gain');
    expect(weightGoalFor('maintain')).toBe('maintain');
    expect(weightGoalFor(undefined)).toBe('maintain');
  });
});
