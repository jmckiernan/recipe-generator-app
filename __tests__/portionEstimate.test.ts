// The size helper: daily calories from height, weight, age, sex, activity and goal
// (Mifflin-St Jeor × activity, ±500 to lose or gain, never under 1,200), and the
// adult size for them, with average-size women and men in the middle.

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

  it('makes average-size women and men an Adult', () => {
    const person = (feet: number, inches: number, pounds: number, sex: 'male' | 'female', activity: Body['activity'] = 'light') =>
      suggestAdultSize({ heightCm: feetInchesToCm(feet, inches), weightKg: poundsToKg(pounds), age: 35, sex, activity, goal: 'maintain' });
    expect(person(5, 4, 170, 'female')).toEqual({ kind: 'size', calories: 2000, portion: 'adult' }); // US average woman
    expect(person(5, 4, 130, 'female')).toEqual({ kind: 'size', calories: 1750, portion: 'adult' });
    expect(person(5, 10, 180, 'male')).toEqual({ kind: 'size', calories: 2400, portion: 'adult' });
    expect(person(5, 9, 200, 'male')).toEqual({ kind: 'size', calories: 2500, portion: 'adult' }); // US average man
    expect(person(6, 0, 200, 'male')).toEqual({ kind: 'size', calories: 2600, portion: 'adult' });
    // Bigger, or a lot more active, is a larger adult.
    expect(person(6, 2, 220, 'male')).toEqual({ kind: 'size', calories: 2750, portion: 'large_adult' });
    expect(person(5, 10, 180, 'male', 'active')).toEqual({ kind: 'size', calories: 2700, portion: 'large_adult' });
  });

  it('moves with activity and goal', () => {
    expect(suggestAdultSize({ ...bigMan, activity: 'sitting' })).toMatchObject({ calories: 2600, portion: 'adult' });
    expect(suggestAdultSize({ ...bigMan, activity: 'active' })).toMatchObject({ calories: 3400, portion: 'xl_adult' });
    expect(suggestAdultSize({ ...bigMan, goal: 'lose' })).toMatchObject({ calories: 2500, portion: 'adult' });
    expect(suggestAdultSize({ ...smallWoman, activity: 'active', goal: 'gain' })).toMatchObject({ calories: 2300, portion: 'adult' }); // 1,778 + 500
  });

  it('uses a wide middle: under 1,700 / 1,700 to 2,650 / 2,650 to 3,000 / 3,000 or more', () => {
    expect(adultSizeForCalories(1200)).toBe('small_adult');
    expect(adultSizeForCalories(1650)).toBe('small_adult');
    expect(adultSizeForCalories(1700)).toBe('adult');
    expect(adultSizeForCalories(2600)).toBe('adult');
    expect(adultSizeForCalories(2650)).toBe('large_adult');
    expect(adultSizeForCalories(2950)).toBe('large_adult');
    expect(adultSizeForCalories(3000)).toBe('xl_adult');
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
