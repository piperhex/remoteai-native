#import <React/RCTBridgeModule.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

@interface IncomingShareInbox : NSObject <RCTBridgeModule>
@end

@implementation IncomingShareInbox
RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }

// Remove the system's imported copy only after the batch is complete.
- (BOOL)importDocument:(NSURL *)url root:(NSURL *)root error:(NSError **)error {
    NSFileManager *fs = NSFileManager.defaultManager;
    NSString *batch = NSUUID.UUID.UUIDString;
    NSURL *staging = [root URLByAppendingPathComponent:[@"." stringByAppendingString:batch]];
    NSNumber *size;
    if (![url getResourceValue:&size forKey:NSURLFileSizeKey error:error]) return NO;
    UTType *type = [UTType typeWithFilenameExtension:url.pathExtension];
    NSArray *items = @[@{@"name": url.lastPathComponent, @"size": size ?: @0,
                         @"mime": type.preferredMIMEType ?: @"application/octet-stream"}];
    NSData *data = [NSJSONSerialization dataWithJSONObject:items options:0 error:error];
    if (!data || ![fs createDirectoryAtURL:staging withIntermediateDirectories:YES attributes:nil error:error]) return NO;
    BOOL ready = [data writeToURL:[staging URLByAppendingPathComponent:@"files.json"] options:0 error:error]
        && [fs copyItemAtURL:url toURL:[staging URLByAppendingPathComponent:@"0"] error:error]
        && [fs moveItemAtURL:staging toURL:[root URLByAppendingPathComponent:batch] error:error];
    if (!ready) { [fs removeItemAtURL:staging error:nil]; return NO; }
    return [fs removeItemAtURL:url error:error];
}

RCT_REMAP_METHOD(collect, collectWithResolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
    NSFileManager *fs = NSFileManager.defaultManager;
    NSURL *cache = [fs URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    NSURL *root = [cache URLByAppendingPathComponent:@"incoming-share"];
    NSURL *documents = [fs URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    NSString *group = [NSBundle.mainBundle objectForInfoDictionaryKey:@"IncomingShareGroup"];
    NSURL *container = [fs containerURLForSecurityApplicationGroupIdentifier:group];
    NSError *error = nil;
    if (![fs createDirectoryAtURL:root withIntermediateDirectories:YES attributes:nil error:&error]) {
        reject(@"inbox", @"Import failed", error); return;
    }
    NSURL *shared = [container URLByAppendingPathComponent:@"incoming-share"];
    for (NSURL *folder in (shared ? [fs contentsOfDirectoryAtURL:shared includingPropertiesForKeys:nil
                                                       options:NSDirectoryEnumerationSkipsHiddenFiles error:nil] : @[])) {
        if (![[NSUUID alloc] initWithUUIDString:folder.lastPathComponent]) continue;
        if (![fs moveItemAtURL:folder toURL:[root URLByAppendingPathComponent:folder.lastPathComponent] error:&error]) break;
    }
    NSString *temporaryInbox = [NSBundle.mainBundle.bundleIdentifier stringByAppendingString:@"-Inbox"];
    NSArray *inboxes = @[[documents URLByAppendingPathComponent:@"Inbox"],
                         [fs.temporaryDirectory URLByAppendingPathComponent:temporaryInbox]];
    for (NSURL *inbox in inboxes) {
        for (NSURL *file in [fs contentsOfDirectoryAtURL:inbox includingPropertiesForKeys:nil options:0 error:nil]) {
            NSNumber *regular;
            if (error || ![file getResourceValue:&regular forKey:NSURLIsRegularFileKey error:&error]) break;
            if (regular.boolValue && ![self importDocument:file root:root error:&error]) break;
        }
    }
    if (error) reject(@"inbox", @"Import failed", error);
    else resolve(nil);
}
@end
