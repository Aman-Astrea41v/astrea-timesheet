import {
    setSessionToken,
    getSessionToken,
    clearSessionState,
    isUnauthorizedError,
    handleSessionExpired,
    getTodayIST,
    checkForPunchOutIs9Hour,
    formatMinutesToDuration,
    formatSecondsToHMS,
    formatReadableDateIST,
    sanitizeCsvCell,
    buildCsvContent,
    triggerCsvDownload
} from 'c/utils';
import { publish } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';

describe('c-utils', () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const OriginalBlob = global.Blob;

    afterEach(() => {
        jest.useRealTimers();
        sessionStorage.clear();
        URL.createObjectURL = originalCreateObjectUrl;
        URL.revokeObjectURL = originalRevokeObjectUrl;
        global.Blob = OriginalBlob;
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        jest.clearAllMocks();
        jest.restoreAllMocks();
    });

    it('stores, reads, and clears session token without keeping legacy state', () => {
        sessionStorage.setItem('uid', 'legacy-uid');
        sessionStorage.setItem('otp', '123456');
        setSessionToken('opaque-tok');
        expect(getSessionToken()).toBe('opaque-tok');

        clearSessionState();
        expect(getSessionToken()).toBeNull();
        expect(sessionStorage.getItem('uid')).toBeNull();
        expect(sessionStorage.getItem('otp')).toBeNull();
    });

    it('detects UNAUTHORIZED_SESSION and publishes SESSION_EXPIRED on LMS', () => {
        expect(isUnauthorizedError({ body: { message: 'UNAUTHORIZED_SESSION: Expired' } })).toBe(true);
        expect(isUnauthorizedError({ body: { message: 'Other error' } })).toBe(false);

        setSessionToken('tok-to-clear');
        handleSessionExpired({ messageContext: {} });
        expect(getSessionToken()).toBeNull();
        expect(publish).toHaveBeenCalledWith({}, MY_CHANNEL, { type: 'SESSION_EXPIRED' });
    });

    it('formats YYYY-MM-DD IST date and evaluates 9-hour duration rule', () => {
        expect(getTodayIST()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(checkForPunchOutIs9Hour('09:00', '18:00').status).toBe(true);
        expect(checkForPunchOutIs9Hour('09:00', '17:30').status).toBe(false);
    });

    it('formats durations, IST readable dates, and sanitizes CSV formulas', () => {
        expect(formatMinutesToDuration(545)).toBe('9h 05m');
        expect(formatMinutesToDuration(-75)).toBe('-1h 15m');
        expect(formatSecondsToHMS(3665)).toBe('01:01:05');
        expect(formatReadableDateIST('2026-12-15')).toContain('2026');
        expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()");
        expect(sanitizeCsvCell('  =CMD()')).toBe("'  =CMD()");
        expect(sanitizeCsvCell('\tTAB')).toBe("'\tTAB");
        expect(sanitizeCsvCell('\rCR')).toBe('"\'\rCR"');
        expect(sanitizeCsvCell('a, "b"')).toBe('"a, ""b"""');
        expect(sanitizeCsvCell('Line1\n"Line2"')).toBe('"Line1\n""Line2"""');
        expect(buildCsvContent(['Col'], [['+SUM(1,2)']])).toBe('Col\r\n"\'+SUM(1,2)"');
    });

    it('creates LWS-safe text/plain CSV Blob with BOM, component anchor, and 3s delayed cleanup', () => {
        jest.useFakeTimers();
        const blobCalls = [];
        global.Blob = jest.fn((parts, options) => {
            const inst = new OriginalBlob(parts, options);
            blobCalls.push({ parts, options, inst });
            return inst;
        });
        URL.createObjectURL = jest.fn(() => 'blob:mock-url');
        URL.revokeObjectURL = jest.fn();

        const createElSpy = jest.spyOn(document, 'createElement');
        const anchor = document.createElement('a');
        createElSpy.mockClear();
        const appendChildSpy = jest.spyOn(document.body, 'appendChild');
        const clickSpy = jest.spyOn(anchor, 'click').mockImplementation(() => {});

        triggerCsvDownload(
            'report_export',
            ['Name', 'Formula', 'Notes'],
            [['Alice, B', '  -1+2', 'Line1\n"Line2"']],
            anchor
        );

        expect(blobCalls.length).toBe(1);
        expect(blobCalls[0].options).toEqual({ type: 'text/plain' });
        expect(blobCalls[0].parts[0]).toBe('\uFEFF');
        expect(blobCalls[0].parts[1]).toContain('"Alice, B"');
        expect(blobCalls[0].parts[1]).toContain("'  -1+2");
        expect(blobCalls[0].parts[1]).toContain('"Line1\n""Line2"""');

        expect(createElSpy).not.toHaveBeenCalled();
        expect(appendChildSpy).not.toHaveBeenCalled();
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(anchor.download).toBe('report_export.csv');
        expect(anchor.href).toBe('blob:mock-url');

        // Revocation must wait ~3 seconds rather than happening immediately
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        jest.advanceTimersByTime(2999);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
        expect(anchor.getAttribute('href')).toBeNull();
    });

    it('reports stage-specific CSV errors and still schedules delayed URL revocation on click failure', () => {
        jest.useFakeTimers();
        const anchor = document.createElement('a');
        URL.createObjectURL = jest.fn(() => 'blob:err-url');
        URL.revokeObjectURL = jest.fn();

        // Stage 1: Blob creation failure
        global.Blob = jest.fn(() => {
            throw new Error('Blob disallowed');
        });
        expect(() => triggerCsvDownload('x', ['Col'], [['ok']], anchor)).toThrow('Blob creation: Blob disallowed');

        // Stage 2: Object URL creation failure
        global.Blob = jest.fn((parts, options) => new OriginalBlob(parts, options));
        URL.createObjectURL = jest.fn(() => {
            throw new Error('URL disallowed');
        });
        expect(() => triggerCsvDownload('x', ['Col'], [['ok']], anchor)).toThrow(
            'Object URL creation: URL disallowed'
        );

        // Stage 3: Download link preparation failure (missing anchor) -> still cleans up created URL
        URL.createObjectURL = jest.fn(() => 'blob:err-url');
        expect(() => triggerCsvDownload('x', ['Col'], [['ok']], null)).toThrow(
            'Download link preparation: CSV download element is unavailable.'
        );
        jest.advanceTimersByTime(3000);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:err-url');

        // Stage 4: Download initiation failure -> delayed cleanup still fires
        URL.revokeObjectURL.mockClear();
        jest.spyOn(anchor, 'click').mockImplementation(() => {
            throw new Error('Blocked download');
        });
        expect(() => triggerCsvDownload('valid.csv', ['Col'], [['@cmd']], anchor)).toThrow(
            'Download initiation: Blocked download'
        );
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        jest.advanceTimersByTime(3000);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:err-url');
    });
});
