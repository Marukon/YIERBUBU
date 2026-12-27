// The action catalog and collaboration clock need these durations at startup.
// Keep the pose calculations in the deferred artwork bundle.
export const exitMs = 2_700; // Shared by the solo and guest exits.

export const highFiveFrameMs = 90;
export const highFiveReleaseFrame = 14;
export const highFiveReturnFrames = 5;
export const highFiveMs = (highFiveReleaseFrame + highFiveReturnFrames) * highFiveFrameMs;

// 仅在双人办公时接受 teamReview，当前这一轮敲键结束后才插入托腮。
// 左侧继续完整的七拍敲键，回到原来的落键相位后再开始击掌。
export const typingBeatMs = 270;
export const reviewMs = 7 * typingBeatMs;
