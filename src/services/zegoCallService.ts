import { ZIM } from "zego-zim-web";
import { ZegoUIKitPrebuilt } from "@zegocloud/zego-uikit-prebuilt";

export interface ZegoCallHandlers {
    onIncomingCallReceived?: (callerName: string) => void;
    onOutgoingCallAccepted?: (calleeName: string) => void;
    onCallInvitationEnded?: (reason: string, peerUserID: string | null, isCallInitiator: boolean) => void;
    onCallEnded?: (peerUserID: string) => void;
}
class ZegoCallService {
    private isCallInitiator = false;
    private instance: ZegoUIKitPrebuilt | null = null;
    private currentUserID: string | null = null;
    private peerUserID: string | null = null;
    private hasJoinedCall = false;
    private hasReportedCallEnd = false;
    private onCallEndedHandler?: (peerUserID: string) => void;
    private notifyCallEnded(): void {
        if (
            !this.hasJoinedCall ||
            this.hasReportedCallEnd ||
            !this.peerUserID
        ) {
            return;
        }
        this.hasReportedCallEnd = true;
        this.onCallEndedHandler?.(this.peerUserID);
    }
    async initialize(
        userID: string,
        getCallContainer: () => HTMLElement | null,
        handlers: ZegoCallHandlers = {}
    ): Promise<void> {
        if (this.instance && this.currentUserID === userID) {
            return;
        }
        this.destroy();
        const appID = Number(import.meta.env.VITE_ZEGO_APP_ID);
        const serverSecret = import.meta.env.VITE_ZEGO_SERVER_SECRET;
        if (!Number.isSafeInteger(appID) || appID <= 0 || !serverSecret) {
            throw new Error("Chưa cấu hình thông tin ZEGOCLOUD.");
        }
        if (!/^[a-zA-Z0-9_]{1,32}$/.test(userID)) {
            throw new Error("Username không hợp lệ.");
        }
        const kitToken = ZegoUIKitPrebuilt.generateKitTokenForTest(
            appID,
            serverSecret,
            "",
            userID,
            userID
        );
        const instance = ZegoUIKitPrebuilt.create(kitToken);
        instance.addPlugins({ ZIM });
        this.onCallEndedHandler = handlers.onCallEnded;
        instance.setCallInvitationConfig({
            endCallWhenInitiatorLeave: true,
            onIncomingCallReceived: (_callID, caller) => {
                this.peerUserID = caller.userID;
                this.isCallInitiator = false;
                this.hasJoinedCall = false;
                this.hasReportedCallEnd = false;
                handlers.onIncomingCallReceived?.(
                    caller.userName || caller.userID
                );
            },
            onOutgoingCallAccepted: (_callID, callee) => {
                this.peerUserID = callee.userID;
                handlers.onOutgoingCallAccepted?.(
                    callee.userName || callee.userID
                );
            },
            onCallInvitationEnded: (reason) => {
                handlers.onCallInvitationEnded?.(String(reason), this.peerUserID, this.isCallInitiator);
            },
            onSetRoomConfigBeforeJoining: () => ({
                container: getCallContainer(),
                maxUsers: 2,
                scenario: {
                    mode: ZegoUIKitPrebuilt.OneONoneCall
                },
                autoLeaveRoomWhenOnlySelfInRoom: true,
                turnOnCameraWhenJoining: true,
                turnOnMicrophoneWhenJoining: true,
                showMyCameraToggleButton: true,
                showMyMicrophoneToggleButton: true,
                showAudioVideoSettingsButton: true,
                showTextChat: false,
                showUserList: false,
                showScreenSharingButton: false,
                showLayoutButton: false,
                showLeaveRoomConfirmDialog: true,
                onJoinRoom: () => {
                    this.hasJoinedCall = true;
                },
                onLeaveRoom: () => {},
                onUserLeave: (users) => {
                    const peerLeft = users.some(
                        user => user.userID === this.peerUserID
                    );
                    if (peerLeft) {
                        this.notifyCallEnded();
                    }
                }
            })
        });
        this.instance = instance;
        this.currentUserID = userID;
    }

    async call(targetUserID: string): Promise<void> {
        if (!this.instance) {
            throw new Error("Dịch vụ Video Call chưa được khởi tạo.");
        }
        if (!/^[a-zA-Z0-9_]{1,32}$/.test(targetUserID)) {
            throw new Error("Tài khoản người nhận không hợp lệ.");
        }

        if (targetUserID === this.currentUserID) {
            throw new Error("Bạn không thể gọi video cho chính mình.");
        }
        this.peerUserID = targetUserID;
        this.isCallInitiator = true;
        this.hasJoinedCall = false;
        this.hasReportedCallEnd = false;

        try {
            const result = await this.instance.sendCallInvitation({
                callees: [
                    {
                        userID: targetUserID,
                        userName: targetUserID
                    }
                ],
                callType: ZegoUIKitPrebuilt.InvitationTypeVideoCall,
                timeout: 60
            });

            if (result.errorInvitees.some(
                user => user.userID === targetUserID
            )) {
                throw new Error("Không thể gửi lời mời gọi.");
            }
        } catch (error) {
            this.peerUserID = null;
            this.hasJoinedCall = false;
            throw error;
        }
    }

    destroy(): void {
        this.instance?.destroy();
        this.instance = null;
        this.currentUserID = null;
        this.isCallInitiator = false;
        this.peerUserID = null;
        this.hasJoinedCall = false;
        this.hasReportedCallEnd = false;
        this.onCallEndedHandler = undefined;
    }
}
export const zegoCallService = new ZegoCallService();
