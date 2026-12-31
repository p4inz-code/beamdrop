// BeamStream OBS WebSocket v5 Compatibility Dispatcher (/ws/obs)
// Allows Stream Deck, Touch Portal, and automation scripts to control BeamStream.

function handleObsWsMessage(server, rawMsg) {
  let msg = rawMsg;
  if (typeof rawMsg === 'string') {
    try { msg = JSON.parse(rawMsg); } catch { return null; }
  }
  if (!msg || typeof msg !== 'object') return null;

  const op = Number(msg.op);
  // op 1 = Identify -> op 2 = Identified
  if (op === 1) {
    return { op: 2, d: { negotiatedRpcVersion: 1 } };
  }
  // op 6 = Request -> op 7 = RequestResponse
  if (op !== 6 || !msg.d) return null;

  const { requestType, requestId, requestData = {} } = msg.d;
  const ok = (responseData = {}) => ({
    op: 7,
    d: {
      requestType,
      requestId,
      requestStatus: { result: true, code: 100 },
      responseData
    }
  });
  const fail = (code = 600, comment = 'Unsupported request') => ({
    op: 7,
    d: {
      requestType,
      requestId,
      requestStatus: { result: false, code, comment }
    }
  });

  switch (requestType) {
    case 'GetVersion':
      return ok({
        obsVersion: '30.2.0-beamstream',
        obsWebSocketVersion: '5.5.0',
        rpcVersion: 1,
        availableRequests: [
          'GetVersion',
          'GetSceneList',
          'SetCurrentProgramScene',
          'GetStreamStatus',
          'ToggleStream',
          'GetRecordStatus',
          'ToggleRecord',
          'SaveReplayBuffer',
          'GetStats'
        ],
        platform: process.platform
      });

    case 'GetSceneList': {
      const scenes = server.obsBridgeState?.scenes || [
        { sceneName: '1. Main Feed', sceneIndex: 0 },
        { sceneName: '2. Cam + Screen', sceneIndex: 1 },
        { sceneName: '3. BRB / Lobby', sceneIndex: 2 }
      ];
      const currentProgramSceneName = server.obsBridgeState?.currentScene || scenes[0]?.sceneName || '1. Main Feed';
      return ok({ currentProgramSceneName, scenes });
    }

    case 'SetCurrentProgramScene': {
      const name = String(requestData.sceneName || '').slice(0, 64);
      if (!name) return fail(400, 'sceneName is required');
      server.obsBridgeState = server.obsBridgeState || {};
      server.obsBridgeState.currentScene = name;
      server.broadcastHostEvent?.({ type: 'obs_ws_scene', sceneName: name });
      return ok({});
    }

    case 'GetStreamStatus':
      return ok({
        outputActive: Boolean(server.streamState?.active),
        outputReconnecting: false,
        outputDuration: server.streamState?.startedAt ? Math.max(0, Date.now() - server.streamState.startedAt) : 0,
        outputBytes: 0
      });

    case 'ToggleStream': {
      server.streamState.active = !server.streamState.active;
      if (server.streamState.active && !server.streamState.startedAt) {
        server.streamState.startedAt = Date.now();
      }
      server.broadcastHostEvent?.({ type: 'obs_ws_toggle_stream', active: server.streamState.active });
      return ok({ outputActive: server.streamState.active });
    }

    case 'GetRecordStatus':
      return ok({
        outputActive: Boolean(server.obsBridgeState?.recording),
        outputPaused: false,
        outputDuration: 0
      });

    case 'ToggleRecord': {
      server.obsBridgeState = server.obsBridgeState || {};
      server.obsBridgeState.recording = !server.obsBridgeState.recording;
      server.broadcastHostEvent?.({ type: 'obs_ws_toggle_record', outputActive: server.obsBridgeState.recording });
      return ok({ outputActive: server.obsBridgeState.recording });
    }

    case 'SaveReplayBuffer':
      server.broadcastHostEvent?.({ type: 'obs_ws_save_replay' });
      return ok({});

    case 'GetStats':
      return ok({
        activeFps: 60,
        cpuUsage: 0,
        memoryUsage: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        activeViewers: server.viewers ? server.viewers.size : 0,
        bitrateMbps: server.streamState?.bitrateMbps ?? 0
      });

    default:
      return fail(204, `Unknown requestType: ${String(requestType || '')}`);
  }
}

module.exports = { handleObsWsMessage };
