import { LightningElement, api, wire } from 'lwc';
import { MessageContext } from 'lightning/messageService';
import uploadPunchInImage from '@salesforce/apex/DriveIntegration.uploadPunchInImage';
import {
    getSessionToken,
    handleSessionExpired,
    isUnauthorizedError,
    showAlert
} from 'c/utils';

export default class VideoCapture extends LightningElement {
    @api punchstatus;

    cameraStarted = false;
    stream = null;
    retake = false;
    image = null;
    baseImage = null;
    isLoading = false;
    isCapturing = false;
    isConfirming = false;
    cameraError = '';

    @wire(MessageContext)
    messageContext;

    get loadingLabel() {
        return this.isConfirming ? 'Uploading verification photo...' : 'Starting camera...';
    }

    get isCaptureDisabled() {
        return this.isLoading || this.isCapturing || !this.cameraStarted;
    }

    get isConfirmDisabled() {
        return this.isLoading || this.isConfirming || !this.baseImage;
    }

    get confirmButtonLabel() {
        return this.isConfirming ? 'Uploading...' : 'Confirm & Submit';
    }

    async renderedCallback() {
        if (!this.retake && !this.cameraError && !this.cameraStarted) {
            await this.startCapture();
        }
    }

    async startCapture() {
        if (this.cameraStarted) {
            return;
        }
        const video = this.template.querySelector('.video');
        if (!video) {
            return;
        }
        this.cameraStarted = true;
        this.cameraError = '';

        try {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error('Camera API is not supported by this browser.');
            }
            if (navigator.mediaDevices.enumerateDevices) {
                const devices = await navigator.mediaDevices.enumerateDevices();
                const hasCamera = devices.some((device) => device.kind === 'videoinput');
                if (!hasCamera) {
                    throw new Error('No camera detected. Please connect a working laptop camera.');
                }
            }

            this.stream = await navigator.mediaDevices.getUserMedia({ video: true });
            video.srcObject = this.stream;

            await new Promise((resolve) => {
                if (video.readyState >= 1) {
                    resolve();
                } else {
                    video.onloadedmetadata = () => resolve();
                }
            });
        } catch (error) {
            this.cameraStarted = false;
            this.cameraError = error?.message || 'Unable to access camera. Check browser permissions.';
            showAlert(this, 'Camera Error', this.cameraError, 'error');
            this.stopCamera(video);
        }
    }

    handleRetryCamera() {
        this.cameraError = '';
        this.cameraStarted = false;
        this.retake = false;
    }

    captureImage() {
        if (this.isCapturing) {
            return;
        }
        this.isCapturing = true;
        const video = this.template.querySelector('.video');

        try {
            if (!video || !video.videoWidth || !video.videoHeight) {
                throw new Error('Camera stream is still initializing. Please wait a moment and try again.');
            }
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            this.image = canvas.toDataURL('image/png');
            this.baseImage = this.image.split(',')[1];
            this.stopCamera(video);
            this.retake = true;
        } catch (error) {
            showAlert(this, 'Error', error?.message || 'Unable to capture photo.', 'error');
        } finally {
            this.isCapturing = false;
        }
    }

    retakeImage() {
        if (this.isConfirming) {
            return;
        }
        this.image = null;
        this.baseImage = null;
        this.cameraStarted = false;
        this.cameraError = '';
        this.retake = false;
    }

    async confirmImage() {
        if (this.isConfirming || !this.baseImage) {
            return;
        }
        this.isLoading = true;
        this.isConfirming = true;
        const video = this.template.querySelector('.video');

        try {
            const sessionToken = getSessionToken();
            if (!sessionToken) {
                handleSessionExpired(this);
                return;
            }

            await uploadPunchInImage({
                sessionToken,
                image: this.baseImage,
                punchStatus: this.punchstatus
            });

            this.stopCamera(video);
            showAlert(this, 'Success', 'Verification photo uploaded.', 'success');
            this.dispatchEvent(
                new CustomEvent('captured', {
                    detail: { success: true, punchstatus: this.punchstatus }
                })
            );
        } catch (err) {
            if (isUnauthorizedError(err)) {
                handleSessionExpired(this);
            } else {
                const msg = err?.body?.message || 'Photo upload failed. Attendance was not submitted.';
                showAlert(this, 'Upload Failed', msg, 'error');
            }
        } finally {
            this.isLoading = false;
            this.isConfirming = false;
        }
    }

    handleCancel() {
        if (this.isConfirming) {
            return;
        }
        this.stopCamera(this.template.querySelector('.video'));
        this.dispatchEvent(new CustomEvent('cancel'));
    }

    disconnectedCallback() {
        this.stopCamera(this.template?.querySelector('.video'));
    }

    stopCamera(video) {
        if (this.stream) {
            this.stream.getTracks().forEach((track) => track.stop());
            this.stream = null;
        }
        if (video) {
            video.srcObject = null;
        }
        this.cameraStarted = false;
    }
}
