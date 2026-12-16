import { createElement } from '@lwc/engine-dom';
import VideoCapture from 'c/videoCapture';
import uploadPunchInImage from '@salesforce/apex/DriveIntegration.uploadPunchInImage';

jest.mock('@salesforce/apex/DriveIntegration.uploadPunchInImage', () => ({ default: jest.fn() }), { virtual: true });

const flushPromises = () =>
    Array.from({ length: 6 }).reduce((p) => p.then(() => Promise.resolve()), Promise.resolve());

describe('c-video-capture', () => {
    const originalMediaDevices = navigator.mediaDevices;
    let stopTrackSpy;

    beforeEach(() => {
        stopTrackSpy = jest.fn();
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: {
                enumerateDevices: jest.fn().mockResolvedValue([{ kind: 'videoinput' }]),
                getUserMedia: jest.fn().mockResolvedValue({
                    getTracks: () => [{ stop: stopTrackSpy }]
                })
            }
        });
    });

    afterEach(() => {
        Object.defineProperty(navigator, 'mediaDevices', {
            configurable: true,
            value: originalMediaDevices
        });
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('captures snapshot, uploads base64 image with sessionToken, and stops camera tracks', async () => {
        sessionStorage.setItem('tsSessionToken', 'vid-sess-1');
        uploadPunchInImage.mockResolvedValue();

        const element = createElement('c-video-capture', { is: VideoCapture });
        element.punchstatus = 'punchin';
        const capturedHandler = jest.fn();
        element.addEventListener('captured', capturedHandler);
        document.body.appendChild(element);

        const videoEl = element.shadowRoot.querySelector('video.video');
        expect(videoEl).not.toBeNull();
        Object.defineProperty(videoEl, 'readyState', { configurable: true, value: 4 });
        Object.defineProperty(videoEl, 'videoWidth', { configurable: true, value: 640 });
        Object.defineProperty(videoEl, 'videoHeight', { configurable: true, value: 480 });
        await flushPromises();

        const canvasMock = {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage: jest.fn() }),
            toDataURL: () => 'data:image/png;base64,QUJD'
        };
        const originalCreateElement = document.createElement.bind(document);
        const createSpy = jest.spyOn(document, 'createElement').mockImplementation((tagName) => {
            if (tagName === 'canvas') {
                return canvasMock;
            }
            return originalCreateElement(tagName);
        });

        element.shadowRoot.querySelector('[data-action="capture"]').click();
        await flushPromises();
        createSpy.mockRestore();

        expect(stopTrackSpy).toHaveBeenCalled();
        const confirmBtn = element.shadowRoot.querySelector('[data-action="confirm"]');
        expect(confirmBtn).not.toBeNull();
        confirmBtn.click();
        await flushPromises();

        expect(uploadPunchInImage).toHaveBeenCalledWith({
            sessionToken: 'vid-sess-1',
            image: 'QUJD',
            punchStatus: 'punchin'
        });
        expect(capturedHandler).toHaveBeenCalledTimes(1);
    });

    it('renders camera error state when camera access fails and dispatches cancel cleanly', async () => {
        navigator.mediaDevices.enumerateDevices.mockResolvedValue([]);
        const element = createElement('c-video-capture', { is: VideoCapture });
        const cancelHandler = jest.fn();
        element.addEventListener('cancel', cancelHandler);
        document.body.appendChild(element);
        await flushPromises();

        expect(element.shadowRoot.textContent).toContain('Camera Verification Unavailable');
        element.shadowRoot.querySelector('[data-action="cancel-camera"]').click();
        expect(cancelHandler).toHaveBeenCalledTimes(1);
    });
});
