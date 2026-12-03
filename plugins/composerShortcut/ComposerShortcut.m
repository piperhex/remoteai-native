#import <React/RCTView.h>
#import <React/RCTViewManager.h>

static BOOL HasEditableTextResponder(UIView *view)
{
  if (view.isFirstResponder && [view isKindOfClass:UITextView.class]) {
    UITextView *input = (UITextView *)view;
    return input.isEditable && input.markedTextRange == nil;
  }
  for (UIView *child in view.subviews) {
    if (HasEditableTextResponder(child)) return YES;
  }
  return NO;
}

@interface ComposerShortcutView : RCTView <UITextPasteDelegate>
@property (nonatomic, copy) RCTDirectEventBlock onSendShortcut;
@property (nonatomic, copy) RCTDirectEventBlock onLongPaste;
@property (nonatomic, assign) NSInteger inlinePasteCharacters;
@property (nonatomic, assign) NSInteger inlinePasteLines;
@end

@implementation ComposerShortcutView

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  [center removeObserver:self name:UITextViewTextDidBeginEditingNotification object:nil];
  if (self.window) {
    [center addObserver:self selector:@selector(editingBegan:) name:UITextViewTextDidBeginEditingNotification object:nil];
  }
}

- (void)editingBegan:(NSNotification *)notification
{
  UITextView *input = notification.object;
  if ([input isDescendantOfView:self] && !input.pasteDelegate) {
    input.pasteDelegate = self;
  }
}

- (BOOL)shouldAttachText:(NSString *)text
{
  if (self.inlinePasteCharacters <= 0 || self.inlinePasteLines <= 0 || !self.onLongPaste) return NO;
  if (text.length > self.inlinePasteCharacters) return YES;
  NSInteger lines = 1;
  for (NSUInteger index = 0; index < text.length; index++) {
    if ([text characterAtIndex:index] == '\n' && ++lines > self.inlinePasteLines) return YES;
  }
  return NO;
}

- (void)textPasteConfigurationSupporting:(id<UITextPasteConfigurationSupporting>)input
                      transformPasteItem:(id<UITextPasteItem>)item
{
  if (self.inlinePasteCharacters <= 0 || !self.onLongPaste || ![item.itemProvider canLoadObjectOfClass:NSString.class]) {
    [item setDefaultResult];
    return;
  }
  // Use the item supplied by the user's paste gesture. UIKit keeps its normal insertion for short text.
  [item.itemProvider loadObjectOfClass:NSString.class completionHandler:^(id<NSItemProviderReading> value, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      NSString *text = [value isKindOfClass:NSString.class] ? (NSString *)value : nil;
      if (!error && text && self.window && [(UIView *)input isDescendantOfView:self] && [self shouldAttachText:text]) {
        [item setNoResult];
        self.onLongPaste(@{@"text": text});
      } else {
        [item setDefaultResult];
      }
    });
  }];
}

- (NSArray<UIKeyCommand *> *)keyCommands
{
  UIKeyCommand *send = [UIKeyCommand keyCommandWithInput:@"\r"
                                           modifierFlags:UIKeyModifierControl
                                                  action:@selector(sendFromKeyboard:)];
  if (@available(iOS 15.0, *)) send.wantsPriorityOverSystemBehavior = YES;
  return @[send];
}

- (BOOL)canPerformAction:(SEL)action withSender:(id)sender
{
  if (action == @selector(sendFromKeyboard:)) return self.onSendShortcut && HasEditableTextResponder(self);
  return [super canPerformAction:action withSender:sender];
}

- (void)sendFromKeyboard:(UIKeyCommand *)command
{
  if (self.onSendShortcut && HasEditableTextResponder(self)) self.onSendShortcut(@{});
}

@end

@interface ComposerShortcutManager : RCTViewManager
@end

@implementation ComposerShortcutManager
RCT_EXPORT_MODULE(ComposerShortcut)
RCT_EXPORT_VIEW_PROPERTY(onSendShortcut, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(onLongPaste, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(inlinePasteCharacters, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(inlinePasteLines, NSInteger)

- (UIView *)view
{
  return [ComposerShortcutView new];
}
@end
