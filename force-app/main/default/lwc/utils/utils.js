import { publish } from 'lightning/messageService';
import TOAST_MESSAGE_CHANNEL from '@salesforce/messageChannel/ToastMessage__c';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';

export const APP_TIME_ZONE = 'Asia/Kolkata';
export const REQUIRED_DAILY_MINUTES = 540;

const SESSION_TOKEN_KEY = 'tsSessionToken';

export function showAlert(component, title, message, theme = 'info') {
    if (!component?.messageContext) return;

    publish(component.messageContext, TOAST_MESSAGE_CHANNEL, {
        title,
        message,
        variant: theme
    });
}

export function setSessionToken(token) {
    try {
        if (token) {
            sessionStorage.setItem(SESSION_TOKEN_KEY, token);
        }
    } catch {
        console.error('Session storage write error');
    }
}

export function getSessionToken() {
    try {
        return sessionStorage.getItem(SESSION_TOKEN_KEY);
    } catch {
        console.error('Session storage read error');
        return null;
    }
}

export function clearSessionState() {
    try {
        sessionStorage.removeItem(SESSION_TOKEN_KEY);
        sessionStorage.removeItem('activeParent');
        sessionStorage.removeItem('activeChild');
        sessionStorage.removeItem('uid');
        sessionStorage.removeItem('email');
        sessionStorage.removeItem('otp');
        sessionStorage.removeItem('resetEmail');
    } catch {
        console.error('Session storage clear error');
    }
}

export function setCookies(name, value) {
    try {
        sessionStorage.setItem(name, value);
    } catch (e) {
        console.error(e);
    }
}

export function getCookies(name) {
    try {
        return sessionStorage.getItem(name) || null;
    } catch (e) {
        console.error(e);
        return null;
    }
}

export function removeCookies(name) {
    try {
        sessionStorage.removeItem(name);
    } catch (err) {
        console.error(err);
    }
}

export function isUnauthorizedError(err) {
    const msg = err?.body?.message || err?.message || '';
    return typeof msg === 'string' && msg.includes('UNAUTHORIZED_SESSION');
}

export function handleSessionExpired(component) {
    clearSessionState();
    showAlert(component, 'Session Expired', 'Your session has expired. Please sign in again.', 'warning');
    if (component?.messageContext) {
        publish(component.messageContext, MY_CHANNEL, { type: 'SESSION_EXPIRED' });
    }
}

export function getTodayIST() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());
}

export function getTimeIST() {
    return new Date().toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour12: false
    });
}

export function msToTime(ms) {
    let totalSeconds = Math.floor(ms / 1000);
    let hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    let minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    return `${hours}:${minutes}`;
}

export function checkForPunchOutIs9Hour(punchInTime, punchOutTime) {
    let [h1, m1] = punchInTime.split(':').map(Number);
    let [h2, m2] = punchOutTime.split(':').map(Number);

    let start = h1 * 60 + m1;
    let end = h2 * 60 + m2;

    if (end < start) end += 24 * 60;

    let totalMinutes = end - start;

    if (totalMinutes >= 540) {
        return { status: true, timeDifference: totalMinutes };
    }
    return { status: false, timeDifference: totalMinutes };
}

export function getFormattedNameAndAbbreviation(fname, lname) {
    let fullName = (fname || '') + ' ' + (lname || '');
    fullName = fullName.trim().length > 0 ? fullName.trim() : 'Unknown';
    let profileText = '';
    let firstExist = fname && fname?.length > 0;
    let secondExist = lname && lname?.length > 0;
    if (firstExist && secondExist) {
        profileText = fname[0] + lname[0];
    } else if (firstExist && !secondExist) {
        profileText = fname.length > 1 ? fname[0] + fname[1] : fname[0];
    } else if (!firstExist && secondExist) {
        profileText = lname.length > 1 ? lname[0] + lname[1] : lname[0];
    } else {
        profileText = 'NA';
    }

    profileText = profileText.toUpperCase();

    return {
        fullName,
        profileText
    };
}

export function formatMinutesToDuration(totalMinutes) {
    const num = Number(totalMinutes) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(Math.round(num));
    const hrs = Math.floor(abs / 60);
    const mins = abs % 60;
    return `${sign}${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function formatSecondsToHMS(totalSeconds) {
    const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hrs = String(Math.floor(safe / 3600)).padStart(2, '0');
    const mins = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
    const secs = String(safe % 60).padStart(2, '0');
    return `${hrs}:${mins}:${secs}`;
}

export function formatReadableDateIST(dateStr) {
    if (!dateStr) {
        return '';
    }
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) {
        return dateStr;
    }
    // Noon UTC falls cleanly at 17:30 IST on the same calendar date
    const utcNoon = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
    return new Intl.DateTimeFormat('en-IN', {
        timeZone: APP_TIME_ZONE,
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    }).format(utcNoon);
}

export function sanitizeCsvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const needsFormulaNeutralization = /^[\t\r\n]/.test(raw) || /^\s*[=+\-@]/.test(raw);
    const safe = needsFormulaNeutralization ? `'${raw}` : raw;
    if (/[",\r\n]/.test(safe)) {
        return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
}

export function buildCsvContent(headers, rows) {
    const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
    const bodyLines = (rows || []).map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
    return [headerLine, ...bodyLines].join('\r\n');
}

export function triggerCsvDownload(filename, headers, rows, anchor) {
    const safeName = String(filename || 'export')
        .toLowerCase()
        .endsWith('.csv')
        ? String(filename)
        : `${filename || 'export'}.csv`;

    const csv = buildCsvContent(headers, rows);

    let blob;
    try {
        blob = new Blob(['\uFEFF', csv], {
            type: 'text/plain'
        });
    } catch (error) {
        console.error('CSV download failed at Blob creation:', error?.message);
        throw new Error(`Blob creation: ${error?.message || 'Unable to create CSV Blob.'}`);
    }

    let url = null;
    try {
        url = URL.createObjectURL(blob);
    } catch (error) {
        console.error('CSV download failed at Object URL creation:', error?.message);
        throw new Error(`Object URL creation: ${error?.message || 'Unable to create object URL.'}`);
    }

    try {
        try {
            if (!anchor || typeof anchor.click !== 'function') {
                throw new Error('CSV download element is unavailable.');
            }
            anchor.href = url;
            anchor.download = safeName;
        } catch (error) {
            console.error('CSV download failed at Download link preparation:', error?.message);
            throw new Error(`Download link preparation: ${error?.message || 'Unable to prepare download link.'}`);
        }

        try {
            anchor.click();
        } catch (error) {
            console.error('CSV download failed at Download initiation:', error?.message);
            throw new Error(`Download initiation: ${error?.message || 'Unable to initiate download.'}`);
        }
    } finally {
        if (url) {
            const downloadUrl = url;
            // Delay revocation so LWS/browser finishes reading the Blob stream before cleanup
            // eslint-disable-next-line @lwc/lwc/no-async-operation
            setTimeout(() => {
                try {
                    URL.revokeObjectURL(downloadUrl);
                } catch {
                    // Ignore post-download URL revocation errors
                }
                if (anchor && anchor.href === downloadUrl) {
                    anchor.removeAttribute('href');
                }
            }, 3000);
        }
    }
}