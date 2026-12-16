import { createElement } from '@lwc/engine-dom';
import Navbar from 'c/navbar';
import getMyProfile from '@salesforce/apex/Users.getMyProfile';
import getUserPunchStatus from '@salesforce/apex/Reports.getUserPunchStatus';
import punchInUserApex from '@salesforce/apex/Reports.punchInUserApex';
import { publish, MessageContext } from 'lightning/messageService';
import MY_CHANNEL from '@salesforce/messageChannel/MyChannel__c';

jest.mock('@salesforce/apex/Users.getMyProfile', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.getUserPunchStatus', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.punchInUserApex', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/Reports.punchOutUserApex', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = async () => {
    for (let i = 0; i < 8; i++) {
        await Promise.resolve();
    }
};

describe('c-navbar', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('loads profile and punch status using sessionToken and dispatches PUNCHIN on punch in', async () => {
        sessionStorage.setItem('tsSessionToken', 'sess-nav-1');
        getMyProfile.mockResolvedValue({
            firstName: 'Alex',
            lastName: 'Roy',
            email: 'alex.roy@astreait.com'
        });
        getUserPunchStatus.mockResolvedValue({
            punchedIn: 'false',
            punchedOut: 'false',
            punchInTime: '',
            punchOutTime: '',
            workMode: ''
        });
        punchInUserApex.mockResolvedValue(true);

        const element = createElement('c-navbar', { is: Navbar });
        document.body.appendChild(element);
        await flushPromises();

        expect(getMyProfile).toHaveBeenCalledWith({ sessionToken: 'sess-nav-1' });
        expect(element.shadowRoot.querySelector('.user-btn').textContent.trim()).toBe('AR');

        const punchInBtn = element.shadowRoot.querySelector('.btn-punch-in');
        expect(punchInBtn).not.toBeNull();
        punchInBtn.click();
        await flushPromises();

        const videoComp = element.shadowRoot.querySelector('c-video-capture');
        expect(videoComp).not.toBeNull();
        expect(videoComp.punchstatus).toBe('punchin');

        videoComp.dispatchEvent(new CustomEvent('captured', { detail: { punchstatus: 'punchin' } }));
        await flushPromises();

        const radioOptions = element.shadowRoot.querySelectorAll('.radio-option');
        radioOptions[1].click();
        await flushPromises();

        const confirmBtn = element.shadowRoot.querySelector('.modal-footer .btn-primary');
        confirmBtn.click();
        await flushPromises();

        expect(punchInUserApex).toHaveBeenCalledWith(
            expect.objectContaining({
                sessionToken: 'sess-nav-1',
                workMode: 'Office'
            })
        );
    });

    it('publishes SESSION_EXPIRED when Apex returns UNAUTHORIZED_SESSION', async () => {
        sessionStorage.setItem('tsSessionToken', 'expired-tok');
        getMyProfile.mockRejectedValue({ body: { message: 'UNAUTHORIZED_SESSION: expired' } });

        const element = createElement('c-navbar', { is: Navbar });
        document.body.appendChild(element);
        MessageContext.emit({});
        await flushPromises();

        expect(sessionStorage.getItem('tsSessionToken')).toBeNull();
        expect(publish).toHaveBeenCalledWith(expect.anything(), MY_CHANNEL, { type: 'SESSION_EXPIRED' });
    });
});
