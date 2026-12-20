// Waste scanner upload, camera capture (desktop & mobile), validation, preview, and Gemini AI workflow

(function () {
  const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
  const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

  const LOADING_MESSAGES = [
    {
      title: 'Sending photograph securely...',
      sub: 'Uploading image to the EcoSort AI server'
    },
    {
      title: 'Analyzing item & material...',
      sub: 'Gemini Vision is inspecting the waste item'
    },
    {
      title: 'Generating disposal guidance...',
      sub: 'Checking category rules and safety precautions'
    }
  ];

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function validateFile(file) {
    if (!file) {
      return 'No file selected. Please choose an image.';
    }

    const hasValidMime = ALLOWED_MIME_TYPES.has(file.type);
    const hasValidExt = ALLOWED_EXTENSIONS.test(file.name || '');

    if (!hasValidMime && !(file.type === '' && hasValidExt)) {
      return 'Unsupported file type. Please upload a JPG, PNG, or WebP photograph.';
    }

    if (file.size === 0) {
      return 'The selected file is empty. Please choose a valid image.';
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return `Image exceeds the 5 MB limit (${formatBytes(file.size)}). Please choose a smaller photograph.`;
    }

    return null;
  }

  /**
   * Scales down large mobile camera captures to JPEG under 5 MB so high-MP phone cameras work seamlessly.
   */
  function normalizeCameraFile(file) {
    return new Promise((resolve, reject) => {
      const needsConversion =
        !ALLOWED_MIME_TYPES.has(file.type) || file.size > MAX_FILE_SIZE_BYTES;

      if (!needsConversion) {
        resolve(file);
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
        const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process camera photograph.'));
          return;
        }

        ctx.drawImage(img, 0, 0, targetW, targetH);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Could not encode camera photograph.'));
              return;
            }
            const baseName = (file.name || 'camera-photo').replace(/\.[^.]+$/, '');
            resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.88
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('The captured photo format is not supported by this browser.'));
      };

      img.src = objectUrl;
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const dropZone = document.getElementById('drop-zone');
    const imageInput = document.getElementById('image-input');
    const cameraInput = document.getElementById('camera-input');
    const browseBtn = document.getElementById('browse-btn');
    const openCameraBtn = document.getElementById('open-camera-btn');
    const nativeCameraBtn = document.getElementById('native-camera-btn');
    const fallbackNativeCameraBtn = document.getElementById('fallback-native-camera-btn');

    const cameraPanel = document.getElementById('camera-panel');
    const cameraVideo = document.getElementById('camera-video');
    const capturePhotoBtn = document.getElementById('capture-photo-btn');
    const switchCameraBtn = document.getElementById('switch-camera-btn');
    const closeCameraBtn = document.getElementById('close-camera-btn');

    const uploadError = document.getElementById('upload-error');
    const uploadErrorText = document.getElementById('upload-error-text');

    const previewEmpty = document.getElementById('preview-empty');
    const previewActive = document.getElementById('preview-active');
    const previewStatus = document.getElementById('preview-status');
    const imagePreview = document.getElementById('image-preview');
    const fileNameEl = document.getElementById('file-name');
    const fileDetailsEl = document.getElementById('file-details');

    const clearBtn = document.getElementById('clear-image-btn');
    const scanBtn = document.getElementById('scan-btn');
    const scanLoading = document.getElementById('scan-loading');
    const loadingTitle = document.getElementById('loading-status-title');
    const loadingSub = document.getElementById('loading-status-sub');

    const analysisResult = document.getElementById('analysis-result');
    const stepEls = Array.from(document.querySelectorAll('.workflow-step'));

    if (!dropZone || !imageInput) return;

    let currentFile = null;
    let isScanning = false;
    let activeStream = null;
    let currentFacingMode = 'environment';

    function setWorkflowStep(activeStep) {
      const order = ['upload', 'preview', 'scan', 'analysis'];
      const activeIdx = order.indexOf(activeStep);

      stepEls.forEach((el) => {
        const step = el.getAttribute('data-step');
        const idx = order.indexOf(step);
        el.classList.remove('is-active', 'is-done');
        if (idx < activeIdx) {
          el.classList.add('is-done');
        } else if (idx === activeIdx) {
          el.classList.add('is-active');
        }
      });
    }

    function showError(message) {
      uploadErrorText.textContent = message;
      uploadError.hidden = false;
    }

    function clearError() {
      uploadErrorText.textContent = '';
      uploadError.hidden = true;
    }

    function stopCameraStream() {
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
        activeStream = null;
      }
      if (cameraVideo) {
        cameraVideo.srcObject = null;
      }
    }

    function closeCameraView() {
      stopCameraStream();
      if (cameraPanel) cameraPanel.hidden = true;
      dropZone.hidden = false;
    }

    async function startLiveCamera(facingMode) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (cameraInput) {
          cameraInput.click();
        } else {
          showError('Camera API is unavailable in this browser.');
        }
        return;
      }

      clearError();
      stopCameraStream();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 }
          },
          audio: false
        });

        activeStream = stream;
        cameraVideo.srcObject = stream;
        await cameraVideo.play().catch(() => { });

        dropZone.hidden = true;
        cameraPanel.hidden = false;
      } catch (err) {
        closeCameraView();
        if (err && err.name === 'NotAllowedError') {
          showError('Camera permission was denied. Allow camera access or use the phone camera app link below.');
        } else if (err && err.name === 'NotFoundError') {
          showError('No camera device was detected. You can upload an image or tap the phone camera option.');
        } else {
          showError('Could not start live camera. Try opening your phone camera app directly or uploading a file.');
        }
      }
    }

    function captureFromLiveCamera() {
      if (!cameraVideo || !cameraVideo.videoWidth || !cameraVideo.videoHeight) {
        showError('Camera feed is still initializing. Please wait a moment and try again.');
        return;
      }

      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(cameraVideo.videoWidth, cameraVideo.videoHeight));
      const targetW = Math.max(1, Math.round(cameraVideo.videoWidth * scale));
      const targetH = Math.max(1, Math.round(cameraVideo.videoHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        showError('Unable to capture frame from camera.');
        return;
      }

      ctx.drawImage(cameraVideo, 0, 0, targetW, targetH);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            showError('Failed to save captured photo.');
            return;
          }
          const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const file = new File([blob], `waste-capture-${stamp}.jpg`, { type: 'image/jpeg' });
          closeCameraView();
          loadPreview(file);
        },
        'image/jpeg',
        0.9
      );
    }

    function resetScanner() {
      if (isScanning) return;
      currentFile = null;
      imageInput.value = '';
      if (cameraInput) cameraInput.value = '';
      imagePreview.onload = null;
      imagePreview.onerror = null;
      imagePreview.removeAttribute('src');
      previewActive.hidden = true;
      previewEmpty.hidden = false;
      if (analysisResult) analysisResult.hidden = true;
      scanLoading.hidden = true;
      scanBtn.disabled = true;
      previewStatus.textContent = 'Waiting for image';
      clearError();
      setWorkflowStep('upload');
    }

    function loadPreview(file) {
      const error = validateFile(file);
      if (error) {
        showError(error);
        imageInput.value = '';
        return;
      }

      clearError();
      const reader = new FileReader();

      reader.onload = (event) => {
        const dataUrl = event.target?.result;
        if (typeof dataUrl !== 'string') {
          showError('Could not read the selected image. Please try another file.');
          return;
        }

        imagePreview.onload = () => {
          currentFile = file;
          fileNameEl.textContent = file.name;
          fileDetailsEl.textContent = `${formatBytes(file.size)} · ${imagePreview.naturalWidth} × ${imagePreview.naturalHeight}px`;
          previewEmpty.hidden = true;
          previewActive.hidden = false;
          if (analysisResult) analysisResult.hidden = true;
          scanBtn.disabled = false;
          previewStatus.textContent = 'Ready to scan';
          setWorkflowStep('preview');
        };

        imagePreview.onerror = () => {
          resetScanner();
          showError('The selected file could not be decoded as an image.');
        };

        imagePreview.src = dataUrl;
      };

      reader.onerror = () => {
        showError('Failed to read the file from disk. Please try again.');
      };

      reader.readAsDataURL(file);
    }

    browseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!isScanning) imageInput.click();
    });

    if (openCameraBtn) {
      openCameraBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!isScanning) startLiveCamera(currentFacingMode);
      });
    }

    function triggerNativeCamera(e) {
      e.stopPropagation();
      if (isScanning || !cameraInput) return;
      closeCameraView();
      cameraInput.click();
    }

    if (nativeCameraBtn) {
      nativeCameraBtn.addEventListener('click', triggerNativeCamera);
    }

    if (fallbackNativeCameraBtn) {
      fallbackNativeCameraBtn.addEventListener('click', triggerNativeCamera);
    }

    if (capturePhotoBtn) {
      capturePhotoBtn.addEventListener('click', captureFromLiveCamera);
    }

    if (switchCameraBtn) {
      switchCameraBtn.addEventListener('click', () => {
        currentFacingMode = currentFacingMode === 'environment' ? 'user' : 'environment';
        startLiveCamera(currentFacingMode);
      });
    }

    if (closeCameraBtn) {
      closeCameraBtn.addEventListener('click', closeCameraView);
    }

    dropZone.addEventListener('click', () => {
      if (!isScanning) imageInput.click();
    });

    dropZone.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !isScanning) {
        e.preventDefault();
        imageInput.click();
      }
    });

    imageInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) {
        loadPreview(file);
      }
    });

    if (cameraInput) {
      cameraInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        clearError();

        try {
          const processed = await normalizeCameraFile(file);
          loadPreview(processed);
        } catch (err) {
          showError(err?.message || 'Could not process the camera photograph.');
          cameraInput.value = '';
        }
      });
    }

    let dragCounter = 0;

    dropZone.addEventListener('dragenter', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (isScanning) return;
      dragCounter += 1;
      dropZone.classList.add('is-dragover');
    });

    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = isScanning ? 'none' : 'copy';
      }
    });

    dropZone.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) {
        dropZone.classList.remove('is-dragover');
      }
    });

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter = 0;
      dropZone.classList.remove('is-dragover');
      if (isScanning) return;

      const file = e.dataTransfer?.files?.[0];
      if (file) {
        loadPreview(file);
      }
    });

    clearBtn.addEventListener('click', resetScanner);

    scanBtn.addEventListener('click', async () => {
      if (!currentFile || isScanning) return;

      isScanning = true;
      scanBtn.disabled = true;
      clearBtn.disabled = true;
      clearError();
      scanLoading.hidden = false;
      previewStatus.textContent = 'Analyzing with Gemini AI...';
      setWorkflowStep('scan');

      try {
        await window.EcoSortAI.analyzeImage(
          imagePreview,
          {
            name: currentFile.name,
            size: currentFile.size,
            type: currentFile.type
          },
          (stageIdx) => {
            const msg = LOADING_MESSAGES[stageIdx] || LOADING_MESSAGES[0];
            loadingTitle.textContent = msg.title;
            loadingSub.textContent = msg.sub;
          }
        );

        setWorkflowStep('analysis');
        window.location.href = 'results.html';
      } catch (err) {
        scanLoading.hidden = true;
        showError(err?.message || 'An unexpected error occurred during Gemini AI analysis.');
        previewStatus.textContent = 'Ready to scan';
        setWorkflowStep('preview');
      } finally {
        isScanning = false;
        scanBtn.disabled = false;
        clearBtn.disabled = false;
      }
    });

    window.addEventListener('pagehide', stopCameraStream);
  });
})();
