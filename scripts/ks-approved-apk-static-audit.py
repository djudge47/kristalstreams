#!/usr/bin/env python3
"""Read-only inventory of the exact approved Kristal Streams APK. No network, keys or app execution."""
import hashlib, json, os, re, struct, sys, zipfile
from collections import Counter, defaultdict
from pathlib import Path

APPROVED = "bf361aee36acb870bcbc255a75cc241333c794ac0a14845b0e04187a962287a8"
FILE = Path("public/downloads/KristalStreams.apk")
U16=lambda b,p:struct.unpack_from("<H",b,p)[0]
U32=lambda b,p:struct.unpack_from("<I",b,p)[0]
U64=lambda b,p:struct.unpack_from("<Q",b,p)[0]

def manifest_attributes(data):
    # Android binary XML chunks, string pool, typed attributes; never return raw
    # content except the explicit public manifest properties below.
    if U16(data,0)!=3: raise ValueError("Not binary Android XML")
    total=U32(data,4); p=U16(data,2); pool=None
    elements=[]
    while p+8<=total:
        kind,head,size=struct.unpack_from("<HHI",data,p)
        if size<head or head<8 or p+size>len(data): raise ValueError("Invalid XML chunk")
        if kind==1:
            n=U32(data,p+8); flags=U32(data,p+16); start=p+U32(data,p+20)
            if n>1000000: raise ValueError("Invalid string pool count")
            def length8(q):
                x=data[q];q+=1
                if x&128:x=((x&127)<<8)|data[q];q+=1
                return x,q
            pool=[]
            for i in range(n):
                q=start+U32(data,p+head+4*i)
                if flags&256:
                    _,q=length8(q); k,q=length8(q)
                    pool.append(data[q:q+k].decode("utf-8","replace"))
                else:
                    k=U16(data,q);q+=2
                    if k&32768:k=((k&32767)<<16)|U16(data,q);q+=2
                    pool.append(data[q:q+2*k].decode("utf-16-le","replace"))
        elif kind==0x102:
            if pool is None: raise ValueError("Missing XML string pool")
            ext=p+head; name=pool[U32(data,ext+4)]; start=ext+U16(data,ext+8)
            stride=U16(data,ext+10); count=U16(data,ext+12); attrs={}
            if stride<20 or start+count*stride>p+size: raise ValueError("Invalid XML attributes")
            for i in range(count):
                q=start+i*stride; key=pool[U32(data,q+4)]; raw=U32(data,q+8);typ=data[q+15];val=U32(data,q+16)
                if raw!=0xffffffff: value=pool[raw]
                elif typ==3: value=pool[val]
                elif typ==0x12: value=bool(val)
                elif typ in (0x10,0x11): value=val
                elif typ in (1,2): value="[resource]"
                else: value=None
                attrs[key]=value
            elements.append((name,attrs))
        p+=size
    return elements

def apk_signing_ids(file, zip_obj):
    cd=zip_obj.start_dir
    if cd<24:return []
    with open(file,"rb") as f:
        f.seek(cd-24); footer=f.read(24)
        if footer[8:]!=b"APK Sig Block 42":return []
        size=U64(footer,0); start=cd-size-8
        if start<0 or size<24 or size>64*1024*1024:return []
        f.seek(start);block=f.read(size+8)
        if U64(block,0)!=size:return []
        ids=[];p=8;end=len(block)-24
        while p<end:
            n=U64(block,p);p+=8
            if n<4 or p+n>end:raise ValueError("Invalid signing block")
            ids.append(U32(block,p));p+=n
        if p!=end:raise ValueError("Invalid signing pairs")
        return ids

def audit(file, expected_hash):
    # Do not extract the APK or inspect actual credentials or full URI strings.
    with open(file,"rb") as f: digest=hashlib.file_digest(f,"sha256").hexdigest()
    if digest!=expected_hash:raise ValueError("APK SHA256 mismatch: refusing analysis of an unapproved binary")
    with zipfile.ZipFile(file) as z:
        entries=z.infolist(); names=[i.filename for i in entries]
        # testzip verifies CRCs and the decompression of all entries.
        if z.testzip() is not None: raise ValueError("APK CRC integrity failed")
        elements=manifest_attributes(z.read("AndroidManifest.xml"))
        ms=next(d for n,d in elements if n=="manifest")
        app=next(d for n,d in elements if n=="application")
        sdk=next((d for n,d in elements if n=="uses-sdk"),{})
        perms={d.get("name") for n,d in elements if n=="uses-permission"}
        features={d.get("name"):d.get("required",True) for n,d in elements if n=="uses-feature"}
        cats={d.get("name") for n,d in elements if n=="category"}
        cats_action={d.get("name") for n,d in elements if n=="action"}
        components=Counter(n for n,d in elements if n in ("activity","activity-alias","service","receiver","provider"))
        native=Counter(); bad_elf=Counter()
        arch={"arm64-v8a":(2,183),"armeabi-v7a":(1,40),"armeabi":(1,40),"x86":(1,3),"x86_64":(2,62)}
        sizes=defaultdict(lambda:{"entries":0,"compressedBytes":0,"uncompressedBytes":0})
        dex=[]
        for i in entries:
            n=i.filename
            group=("nativeLibraries" if re.fullmatch(r"lib/[^/]+/[^/]+\.so",n) else "dex" if re.fullmatch(r"classes(?:\d+)?\.dex",n) else "resources" if n.startswith("res/") or n=="resources.arsc" else "assets" if n.startswith("assets/") else "other")
            g=sizes[group];g["entries"]+=1;g["compressedBytes"]+=i.compress_size;g["uncompressedBytes"]+=i.file_size
            if group=="nativeLibraries":
                abi=n.split("/")[1];native[abi]+=1
                with z.open(i) as f: x=f.read(20)
                if len(x)<20 or x[:4]!=b"\x7fELF" or x[5]!=1 or abi in arch and (x[4],U16(x,18))!=arch[abi]:bad_elf[abi]+=1
            if group=="dex":dex.append(n)
        # Exact marker presence only: no URLs, secrets, usernames, code or raw DEX strings logged.
        markers={
                "ExoPlayer":b"Lcom/google/android/exoplayer2/",
                "Media3":b"Landroidx/media3/",
                "VLC":b"Lorg/videolan/libvlc/",
                "IjkPlayer":b"Ltv/danmaku/ijk/media/player/",
                "OkHttp":b"Lokhttp3/",
                "Retrofit":b"Lretrofit2/",
                "Xtream player API":b"player_api.php",
                "XMLTV endpoint":b"xmltv.php",
                "Live categories":b"get_live_categories",
                "Live streams":b"get_live_streams",
                "VOD categories":b"get_vod_categories",
                "VOD streams":b"get_vod_streams",
                "VOD detail":b"get_vod_info",
                "Series categories":b"get_series_categories",
                "Series list":b"get_series",
                "Series detail":b"get_series_info",
                "EPG short":b"get_short_epg",
                "EPG full":b"get_simple_data_table",
        }
        detected={k:False for k in markers}; classes=0
        for n in dex:
            d=z.read(n)
            if len(d)<112 or d[:4]!=b"dex\n":raise ValueError("Invalid DEX header")
            classes+=U32(d,96)
            for key,needle in markers.items():
                detected[key]=detected[key] or needle in d
        layouts={k:0 for k in ("live","movies","series","epg","search","settings","multiview","login")}
        for n in names:
            if not re.match(r"res/layout[^/]*/[^/]+\.xml$",n):continue
            f=n.rsplit("/",1)[-1].lower()
            for key,pat in {"live":r"live|channel","movies":r"mov(i[e]?|ie)|vod","series":r"series|episode","epg":r"epg|xmltv|program_guide","search":r"search","settings":r"setting","multiview":r"multi.?view|multi.?screen","login":r"login|log_in|user_account"}.items():
                if re.search(pat,f):layouts[key]+=1
        ids=apk_signing_ids(file,z)
        return {
          "approvedSha256":digest,"bytes":os.path.getsize(file),"zipEntries":len(entries),"duplicateZipNames":len(names)-len(set(names)),"archiveCrcPass":True,
          "manifest":{"package":ms.get("package"),"versionName":ms.get("versionName"),"versionCode":ms.get("versionCode"),"minSdk":sdk.get("minSdkVersion"),"targetSdk":sdk.get("targetSdkVersion"),
                "mainIntent": "android.intent.action.MAIN" in cats_action,
                "phoneLauncher":"android.intent.category.LAUNCHER" in cats,
                "tvLauncher":"android.intent.category.LEANBACK_LAUNCHER" in cats,
                "leanbackFeatureRequired":features.get("android.software.leanback","not-declared"),
                "touchscreenFeatureRequired":features.get("android.hardware.touchscreen","not-declared"),
                "usesCleartextTraffic":app.get("usesCleartextTraffic","not-declared"),
                "networkSecurityConfigPresent":"networkSecurityConfig" in app,
                "debuggable":app.get("debuggable",False),
                "internetPermission":"android.permission.INTERNET" in perms,
                "networkStatePermission":"android.permission.ACCESS_NETWORK_STATE" in perms,
                "components":dict(components)},
          "nativeLibrariesByAbi":dict(native),"elfHeaderMismatches":dict(bad_elf),"dexCount":len(dex),"definedClasses":classes,
          "signingSchemeMarkers":{"v1":any(re.fullmatch(r"META-INF/[^/]+\.(RSA|DSA|EC)",n,re.I) for n in names),"v2":0x7109871a in ids,"v3":0xf05368c0 in ids,"v3_1":0x1b93ad61 in ids,
              "cryptographicSignatureVerified":False},
          "sizeBreakdown":dict(sizes),"featureMarkers":detected,"screenLayoutCandidates":layouts,
          "deviceRuntimeExecuted":False,"providerRequests":0,"databaseWrites":0
        }

if __name__=="__main__":
    report=audit(FILE,APPROVED)
    print("KS_APK_STATIC_AUDIT="+json.dumps(report,separators=(",",":"),sort_keys=True),flush=True)
    # The inspection deployment is isolated; its public-facing output contains no audit data.
    out=Path("dist-apk-audit");out.mkdir(exist_ok=True)
    (out/"index.html").write_text("<!doctype html><meta name='robots' content='noindex,nofollow'><title>Read-only diagnostic</title><p>Read-only APK analysis completed.</p>",encoding="utf-8")
