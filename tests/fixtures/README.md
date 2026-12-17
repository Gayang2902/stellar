# Generated playback fixtures

The 12-second test pattern and sine wave are generated locally, not copied from a film. The MP4 and matching HLS segments let Chrome decode real media while Jellyfin API requests are mocked. FFmpeg is only needed to regenerate these files, not to run the tests.

```sh
ffmpeg -f lavfi -i 'testsrc2=size=320x180:rate=10' -f lavfi -i 'sine=frequency=440:sample_rate=44100' -t 12 -c:v libx264 -preset veryfast -crf 32 -pix_fmt yuv420p -g 20 -c:a aac -b:a 32k -movflags +faststart video.mp4
ffmpeg -i video.mp4 -c copy -hls_time 2 -hls_list_size 0 -hls_segment_filename hls/segment%02d.ts hls/main.m3u8
```

The 72-second `seek.mp4` and `seek-hls/` fixtures verify thirty-second seeking without hitting the end of the short clip:

```sh
ffmpeg -f lavfi -i 'testsrc2=size=160x90:rate=5' -f lavfi -i 'sine=frequency=440:sample_rate=16000' -t 72 -c:v libx264 -preset veryfast -crf 35 -pix_fmt yuv420p -g 10 -c:a aac -b:a 16k -movflags +faststart seek.mp4
ffmpeg -i seek.mp4 -c copy -hls_time 12 -hls_list_size 0 -hls_segment_filename seek-hls/segment%02d.ts seek-hls/main.m3u8
```
