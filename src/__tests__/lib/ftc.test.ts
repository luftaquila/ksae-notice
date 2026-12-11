import { describe, it, expect } from 'vitest';
import { ftcBusinessUrl } from '@/lib/ftc';

describe('ftcBusinessUrl', () => {
  it('links the FTC business page by the ten registration digits', () => {
    expect(ftcBusinessUrl('123-45-67890')).toBe('https://www.ftc.go.kr/bizCommPop.do?wrkr_no=1234567890');
    expect(ftcBusinessUrl('1234567890')).toBe('https://www.ftc.go.kr/bizCommPop.do?wrkr_no=1234567890');
  });

  it('gives nothing for a missing or malformed number', () => {
    expect(ftcBusinessUrl('')).toBeNull();
    expect(ftcBusinessUrl('123-45-6789')).toBeNull();
  });
});
