import React, { useState } from 'react';
import { supabase, speedTestPublicKey } from '../../lib/supabase';
import { Activity, Download, Upload, RefreshCw } from 'lucide-react';

const SpeedTest: React.FC = () => {
  const [downloadSpeed, setDownloadSpeed] = useState<number | null>(null);
  const [uploadSpeed, setUploadSpeed] = useState<number | null>(null);
  const [progress, setProgress] = useState('');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formatSpeed = (speedBps: number): string => {
    if (speedBps >= 1000000) {
      return `${(speedBps / 1000000).toFixed(2)} Mbps`;
    }
    if (speedBps >= 1000) {
      return `${(speedBps / 1000).toFixed(2)} Kbps`;
    }
    return `${speedBps.toFixed(2)} bps`;
  };

  const runSpeedTest = async () => {
    setTesting(true);
    setError(null);
    setDownloadSpeed(null);
    setUploadSpeed(null);

    try {
      const endpoint = 'https://jvmaliylbifeboxavrox.supabase.co/functions/v1/speed-test';
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || speedTestPublicKey;
      const headers = { Authorization: `Bearer ${token}`, apikey: speedTestPublicKey };
      const size = 1024 * 1024;
      const transfer = async (type: 'download' | 'upload') => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
          const body = type === 'upload' ? new Uint8Array(size) : undefined;
          if (body) for (let i=0;i<size;i+=65536) crypto.getRandomValues(body.subarray(i,i+65536));
          const start = performance.now();
          const response = await fetch(endpoint + '?type=' + type, {
            method: body ? 'POST' : 'GET', headers, body, cache:'no-store',
            redirect:'error', signal:controller.signal
          });
          if (!response.ok) throw new Error(type + ' test unavailable. Please try again later.');
          if (body) {
            const result = await response.json();
            if (result.received !== true || result.size !== size) throw new Error('Upload could not be verified.');
          } else if ((await response.arrayBuffer()).byteLength !== size) throw new Error('Download could not be verified.');
          return size * 8 / Math.max((performance.now()-start)/1000,0.001);
        } finally { clearTimeout(timeout); }
      };
      const median = (values: number[]) => [...values].sort((a,b) => a-b)[1];
      const downloads: number[] = [];
      const uploads: number[] = [];
      for (let i=0;i<3;i++) {
        setProgress(`Download test ${i+1} of 3`);
        downloads.push(await transfer('download'));
      }
      for (let i=0;i<3;i++) {
        setProgress(`Upload test ${i+1} of 3`);
        uploads.push(await transfer('upload'));
      }
      setDownloadSpeed(median(downloads));
      setUploadSpeed(median(uploads));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete speed test');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="min-h-screen py-32 bg-dark-300">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center mb-8">
            <Activity className="text-primary w-8 h-8 mr-4" />
            <h1 className="text-3xl font-bold text-white">Speed Test</h1>
          </div>

          <div className="bg-dark-100 rounded-xl p-8 border border-gray-800 mb-8">
            <p className="text-gray-300 mb-6">
              Estimate your connection speed to our test server. Each result is the median of three 1 MiB transfers. Results include network latency and may differ from your streaming connection. We recommend:
              <br />
              • At least 5 Mbps for HD streaming
              <br />
              • At least 10 Mbps for Full HD streaming (recommended headroom)
              <br />
              • At least 25 Mbps for 4K streaming
            </p>

            <button
              onClick={runSpeedTest}
              disabled={testing}
              className="w-full bg-primary hover:bg-red-700 disabled:bg-gray-700 text-white py-4 rounded-lg font-medium transition-colors duration-200 flex items-center justify-center"
            >
              {testing ? (
                <>
                  <RefreshCw className="w-5 h-5 mr-2 animate-spin" />
                  {progress || 'Preparing test...'}
                </>
              ) : (
                <>
                  <Activity className="w-5 h-5 mr-2" />
                  Start Speed Test
                </>
              )}
            </button>

            {error && (
              <div className="mt-4 p-4 bg-red-500/10 border border-red-500/20 rounded-lg text-red-500">
                {error}
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-8">
            <div className="bg-dark-100 rounded-xl p-6 border border-gray-800">
              <div className="flex items-center mb-4">
                <Download className="text-primary w-6 h-6 mr-3" />
                <h2 className="text-xl font-semibold text-white">Download Speed</h2>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-white mb-2">
                  {downloadSpeed ? formatSpeed(downloadSpeed) : '---'}
                </div>
                <p className="text-gray-400">Incoming connection speed</p>
              </div>
            </div>

            <div className="bg-dark-100 rounded-xl p-6 border border-gray-800">
              <div className="flex items-center mb-4">
                <Upload className="text-primary w-6 h-6 mr-3" />
                <h2 className="text-xl font-semibold text-white">Upload Speed</h2>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-white mb-2">
                  {uploadSpeed ? formatSpeed(uploadSpeed) : '---'}
                </div>
                <p className="text-gray-400">Outgoing connection speed</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SpeedTest;