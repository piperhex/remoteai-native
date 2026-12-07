#import <React/RCTEventEmitter.h>
#import <React/RCTUtils.h>
#import <UIKit/UIKit.h>

@interface BrowserCloseShortcut : RCTEventEmitter
@property (nonatomic, weak) UIViewController *owner;
@property (nonatomic, strong) UIKeyCommand *shortcut;
@end

static __weak BrowserCloseShortcut *activeBrowser;

@interface UIViewController (RemoteAIBrowserShortcut)
- (void)remoteAiCloseCurrentBrowserTab:(UIKeyCommand *)sender;
@end

@implementation UIViewController (RemoteAIBrowserShortcut)
- (void)remoteAiCloseCurrentBrowserTab:(UIKeyCommand *)sender {
  BrowserCloseShortcut *browser = activeBrowser;
  if (browser && sender == browser.shortcut) [browser sendEventWithName:@"browserCloseTab" body:nil];
}
@end

@implementation BrowserCloseShortcut
RCT_EXPORT_MODULE(BrowserCloseShortcut)
+ (BOOL)requiresMainQueueSetup { return YES; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }
- (NSArray<NSString *> *)supportedEvents { return @[@"browserCloseTab"]; }

RCT_EXPORT_METHOD(setCloseShortcutEnabled:(BOOL)enabled) {
  if (self.shortcut) [self.owner removeKeyCommand:self.shortcut];
  self.shortcut = nil;
  self.owner = nil;
  if (activeBrowser == self) activeBrowser = nil;
  if (!enabled) return;
  self.owner = RCTPresentedViewController();
  self.shortcut = [UIKeyCommand keyCommandWithInput:@"w" modifierFlags:UIKeyModifierControl
                                             action:@selector(remoteAiCloseCurrentBrowserTab:)];
  if (@available(iOS 15.0, *)) self.shortcut.wantsPriorityOverSystemBehavior = YES;
  activeBrowser = self;
  [self.owner addKeyCommand:self.shortcut];
}
- (void)stopObserving { [self setCloseShortcutEnabled:NO]; }
@end
