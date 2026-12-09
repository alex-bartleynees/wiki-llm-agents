# Wait for a folder's OpenCode models to load

OpenCode loads its providers separately for each folder. The first `model.list` for a folder returns before they are ready. Measured on OpenCode 2.4.1, it answered with no models, then with all 13 between 0.2 and 1.8 seconds later, followed by a `model.updated` event for the folder. A folder is cold again whenever the shared server restarts, including after its five idle minutes. Providers can also arrive one at a time, so a first list can be partial.

The app treated that first answer as final. The thread's picker disappeared, and choosing a valid model was refused.

The OpenCode adapter's `listModels` subscribes to events before it asks. While the list is empty, it asks again on each `model.updated`, and every second in case an event is lost, for up to `MODELS_LOADING_LIMIT` (10 seconds). It then returns what it has.

Callers that validate a model pass it as `expectedModel`, which also keeps waiting while the list lacks that model. Rejecting a model OpenCode doesn't offer therefore takes the full limit. Callers that only show the list don't wait for a partial one to fill: the picker asks again when the user goes to choose.

Changing a thread's model validates it in the thread's working folder, the same folder its list came from. Checking against the vault root used another folder's models and configuration.

In the picker, a refused switch appears beside the list, and an empty or failed list offers Retry.
