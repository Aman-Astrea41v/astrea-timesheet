import { LightningElement,wire,api } from 'lwc';
import { showAlert,getCookies } from 'c/utils';
import { MessageContext } from 'lightning/messageService';
// import storeImage from "@salesforce/apex/Reports.storeImage";
import uploadPunchInImage from "@salesforce/apex/DriveIntegration.uploadPunchInImage";
import getUsers from "@salesforce/apex/Users.getUsers";

export default class VideoCapture extends LightningElement {
    cameraStarted = false;
    stream;

    @wire(MessageContext)
    messageContext;

    async renderedCallback(){
        
        if (this.cameraStarted) return;
        this.cameraStarted = true;
        
        const video = this.template.querySelector('.video');
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const hasCamera = devices.some(device => device.kind === 'videoinput');

            if (!hasCamera) {
                await showAlert(
                    this,
                    'Error!',
                    'No camera detected. Please use a device with a working camera.',
                    'error'
                );
                return;
            }

            this.stream = await navigator.mediaDevices.getUserMedia({ video: true });
            video.srcObject = this.stream;

            await new Promise(resolve => {
                video.onloadedmetadata = () => resolve();
            });

            await new Promise(resolve => setTimeout(resolve, 1000));
        } 
        catch (error) {
            console.error('Error accessing camera:', error);
            await showAlert(this,'Error!', 'Error accessing your camera', 'error');
            this.stopCamera(video);
        }
    }

    async captureImage(){
        const video = this.template.querySelector('.video');
        const canvas = this.template.querySelector('.canvas');

        try {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            const dataUrl = canvas.toDataURL('image/png');
            const base64Image = dataUrl.split(',')[1];
            
            const email = await getCookies('email'); 
            const user = await getUsers({email:email});
            
            const filename = `${user?.Custom_user?.Name}-${new Date().toLocaleTimeString("en-US", {timeZone: "Asia/Kolkata"})}.png`;
            await uploadPunchInImage({image:base64Image,filename:filename});

            this.stopCamera(video);
            await showAlert(this,'Success', 'Image Captured Successfully', 'success');

            this.dispatchEvent(new CustomEvent('captured', { detail: { success:true } }));


        } catch (error) {
            console.error('Error accessing camera:', error);
            await showAlert(this,'Error!', 'Error accessing your camera', 'error');
            this.stopCamera(video);
        }
    }

    disconnectedCallback(){
        this.stopCamera(this.template.querySelector('.video'));
    }

    stopCamera(video) {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
        }
        if (video) {
            video.srcObject = null;
        }
    }

}