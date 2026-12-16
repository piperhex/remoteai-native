#import <React/RCTView.h>
#import <React/RCTViewManager.h>
#import <UIKit/UIKit.h>

@interface NoteDropView : RCTView <UIDropInteractionDelegate>
@property(nonatomic, copy) RCTDirectEventBlock onNoteDrop;
@property(nonatomic, assign) NSInteger maxDropBytes;
@property(nonatomic, assign) NSUInteger generation;
@property(nonatomic, assign) BOOL reading;
@end

static BOOL IsMarkdown(NSString *name)
{
  NSString *extension = name.pathExtension.lowercaseString;
  return [extension isEqualToString:@"md"] || [extension isEqualToString:@"markdown"];
}

// iOS only guarantees access to the temporary file during the provider's completion handler.
static NSDictionary *ReadFile(NSURL *url, NSString *suggestion, NSUInteger remaining)
{
  if (!url.isFileURL) return @{@"state": @"importFailed"};
  NSString *name = suggestion.lastPathComponent;
  if (!name.length) name = url.lastPathComponent;
  else if (!name.pathExtension.length && IsMarkdown(url.lastPathComponent)) {
    name = [name stringByAppendingPathExtension:url.pathExtension];
  }
  if (!IsMarkdown(name)) return @{@"state": @"fileType"};
  NSNumber *regular, *size;
  if (![url getResourceValue:&regular forKey:NSURLIsRegularFileKey error:NULL] || !regular.boolValue ||
      ![url getResourceValue:&size forKey:NSURLFileSizeKey error:NULL]) return @{@"state": @"importFailed"};
  if (size.unsignedIntegerValue > remaining) return @{@"state": @"importLimit"};
  NSData *bytes = [NSData dataWithContentsOfURL:url options:NSDataReadingMappedIfSafe error:NULL];
  if (!bytes || bytes.length != size.unsignedIntegerValue) return @{@"state": @"importFailed"};
  return @{@"name": name, @"size": size, @"data": [bytes base64EncodedStringWithOptions:0]};
}

@implementation NoteDropView

- (instancetype)initWithFrame:(CGRect)frame
{
  if ((self = [super initWithFrame:frame])) {
    [self addInteraction:[[UIDropInteraction alloc] initWithDelegate:self]];
  }
  return self;
}

- (void)setMaxDropBytes:(NSInteger)value
{
  if (_maxDropBytes != value) _generation++;
  _maxDropBytes = value;
}

- (BOOL)dropInteraction:(UIDropInteraction *)interaction canHandleSession:(id<UIDropSession>)session
{
  return self.maxDropBytes > 0 && !self.reading && !session.localDragSession &&
    [session hasItemsConformingToTypeIdentifiers:@[@"public.data"]];
}

- (UIDropProposal *)dropInteraction:(UIDropInteraction *)interaction sessionDidUpdate:(id<UIDropSession>)session
{
  return [[UIDropProposal alloc] initWithDropOperation:UIDropOperationCopy];
}

- (void)dropInteraction:(UIDropInteraction *)interaction sessionDidEnter:(id<UIDropSession>)session
{
  if (self.onNoteDrop) self.onNoteDrop(@{@"state": @"over"});
}

- (void)dropInteraction:(UIDropInteraction *)interaction sessionDidExit:(id<UIDropSession>)session
{
  if (self.onNoteDrop) self.onNoteDrop(@{@"state": @"leave"});
}

- (void)dropInteraction:(UIDropInteraction *)interaction sessionDidEnd:(id<UIDropSession>)session
{
  if (self.onNoteDrop) self.onNoteDrop(@{@"state": @"leave"});
}

- (void)readItems:(NSArray<UIDragItem *> *)items files:(NSMutableArray *)files
        remaining:(NSUInteger)remaining generation:(NSUInteger)generation
{
  NSItemProvider *provider = items[files.count].itemProvider;
  NSString *type = [provider registeredTypeIdentifiersWithFileOptions:0].firstObject;
  if (!type) type = provider.registeredTypeIdentifiers.firstObject;
  if (!type) {
    self.reading = NO;
    if (self.onNoteDrop) self.onNoteDrop(@{@"state": @"importFailed"});
    return;
  }
  NSString *name = provider.suggestedName;
  __weak NoteDropView *weakSelf = self;
  [provider loadFileRepresentationForTypeIdentifier:type completionHandler:^(NSURL *url, NSError *error) {
    NSDictionary *file = ReadFile(url, name, remaining);
    dispatch_async(dispatch_get_main_queue(), ^{
      NoteDropView *view = weakSelf;
      if (!view) return;
      if (!view.window || !view.onNoteDrop || generation != view.generation) {
        view.reading = NO;
        return;
      }
      if (!file[@"state"]) [files addObject:file];
      if (file[@"state"] || files.count == items.count) {
        view.reading = NO;
        view.onNoteDrop(file[@"state"] ? file : @{@"state": @"drop", @"files": files});
      } else {
        [view readItems:items files:files remaining:remaining - [file[@"size"] unsignedIntegerValue]
             generation:generation];
      }
    });
  }];
}

- (void)dropInteraction:(UIDropInteraction *)interaction performDrop:(id<UIDropSession>)session
{
  if (self.reading || self.maxDropBytes <= 0 || !session.items.count) return;
  self.reading = YES;
  [self readItems:session.items files:[NSMutableArray array] remaining:self.maxDropBytes generation:self.generation];
}
@end

@interface NoteDropManager : RCTViewManager
@end

@implementation NoteDropManager
RCT_EXPORT_MODULE(NoteDrop)
RCT_EXPORT_VIEW_PROPERTY(onNoteDrop, RCTDirectEventBlock)
RCT_EXPORT_VIEW_PROPERTY(maxDropBytes, NSInteger)
- (UIView *)view { return [[NoteDropView alloc] initWithFrame:CGRectZero]; }
@end
