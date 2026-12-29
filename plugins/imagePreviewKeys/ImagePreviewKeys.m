#import <React/RCTView.h>
#import <React/RCTViewManager.h>

@interface ImagePreviewKeysView : RCTView
@property (nonatomic, copy) RCTDirectEventBlock onImagePage;
@end

@implementation ImagePreviewKeysView

- (BOOL)canBecomeFirstResponder { return YES; }

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  if (!self.window) return;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.window) [self becomeFirstResponder];
  });
}

- (NSArray<UIKeyCommand *> *)keyCommands
{
  UIKeyCommand *left = [UIKeyCommand keyCommandWithInput:UIKeyInputLeftArrow modifierFlags:0 action:@selector(page:)];
  UIKeyCommand *right = [UIKeyCommand keyCommandWithInput:UIKeyInputRightArrow modifierFlags:0 action:@selector(page:)];
  if (@available(iOS 15.0, *)) {
    left.wantsPriorityOverSystemBehavior = YES;
    right.wantsPriorityOverSystemBehavior = YES;
  }
  return @[left, right];
}

- (void)page:(UIKeyCommand *)command
{
  if (!self.isFirstResponder || !self.onImagePage || command.modifierFlags) return;
  NSString *direction = [command.input isEqualToString:UIKeyInputLeftArrow] ? @"previous" : @"next";
  self.onImagePage(@{@"direction": direction});
}
@end

@interface ImagePreviewKeysManager : RCTViewManager
@end

@implementation ImagePreviewKeysManager
RCT_EXPORT_MODULE(ImagePreviewKeys)
RCT_EXPORT_VIEW_PROPERTY(onImagePage, RCTDirectEventBlock)
- (UIView *)view { return [ImagePreviewKeysView new]; }
@end
