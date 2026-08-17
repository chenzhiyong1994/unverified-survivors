const gameCanvas = wx.createCanvas();
const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
const pixelRatio = Math.min(windowInfo.pixelRatio || 1, 3);
const screenWidth = windowInfo.windowWidth || windowInfo.screenWidth;
const screenHeight = windowInfo.windowHeight || windowInfo.screenHeight;

gameCanvas.width = Math.round(screenWidth * pixelRatio);
gameCanvas.height = Math.round(screenHeight * pixelRatio);

const context = gameCanvas.getContext('2d');
context.scale(pixelRatio, pixelRatio);

GameGlobal.canvas = gameCanvas;

export const canvas = gameCanvas;
export const ctx = context;
export const SCREEN_WIDTH = screenWidth;
export const SCREEN_HEIGHT = screenHeight;
export const PIXEL_RATIO = pixelRatio;
export const SAFE_AREA = windowInfo.safeArea || {
  top: 0,
  left: 0,
  right: screenWidth,
  bottom: screenHeight,
  width: screenWidth,
  height: screenHeight,
};
