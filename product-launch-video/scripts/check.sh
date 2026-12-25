#!/bin/sh
# sh scripts/check.sh output/file.mp4 : contact sheets in output/tmp, empty frames, loudness, format.
P=$1; O=output/tmp; cp -n /c/Windows/Fonts/arial.ttf $O/a.ttf 2>/dev/null
T="scale=480:-2,drawtext=fontfile=$O/a.ttf:text='%{pts\:flt}':fontcolor=yellow:fontsize=20:x=4:y=4"
ffmpeg -v error -y -i $P -vf "fps=1,$T,tile=6x10" -frames:v 1 $O/all.jpg &
ffmpeg -v error -y -i $P -vf "select='between(t,0,.4)*not(mod(n,6))+between(t,5.4,6.8)*not(mod(n,6))+between(t,11.1,12.8)*not(mod(n,7))+between(t,19.8,21.4)*not(mod(n,7))+between(t,23.0,25)*not(mod(n,7))+between(t,31.3,32.6)*not(mod(n,6))',$T,tile=6x8" -fps_mode vfr -frames:v 1 $O/tr1.jpg &
ffmpeg -v error -y -i $P -vf "select='between(t,39,40.8)*not(mod(n,8))+between(t,43.2,44.6)*not(mod(n,6))+between(t,46,47.4)*not(mod(n,6))+between(t,49,50.2)*not(mod(n,6))+between(t,51.4,54.8)*not(mod(n,8))',$T,tile=6x8" -fps_mode vfr -frames:v 1 $O/tr2.jpg &
wait
ffmpeg -hide_banner -i $P -vf blackdetect=d=0.05:pix_th=0.09 -af ebur128=peak=true -f null - 2>&1 | grep -E "black_start|^ +(I|Peak):|rror"
ffprobe -v error -show_entries stream=codec_name,profile,width,height,r_frame_rate,pix_fmt,nb_frames,sample_rate:format=duration,size -of default=nw=1 $P
