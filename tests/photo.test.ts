import { describe, expect, it } from 'vitest';
import rules from '../firestore.rules?raw';
import { PHOTO_MAX, cropSquare } from '../src/utils/photo';

describe('cropping a profile picture', () => {
  it('starts with the middle square', () => {
    expect(cropSquare(400, 300, { zoom: 1, cx: 0.5, cy: 0.5 })).toEqual({ x: 50, y: 0, size: 300 });
  });
  it('zooms in and never leaves the picture', () => {
    expect(cropSquare(400, 300, { zoom: 2, cx: 0.5, cy: 0.5 })).toEqual({ x: 125, y: 75, size: 150 });
    expect(cropSquare(400, 300, { zoom: 2, cx: -3, cy: 9 })).toEqual({ x: 0, y: 150, size: 150 });
  });
  it('uses the same size limit as the database', () => {
    expect(rules).toContain(`jpeg.size() <= ${PHOTO_MAX}`);
  });
});
