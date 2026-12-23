"""Makes base.dmg again, only when its picture or its places change. The picture that it has now is in the disk itself,
in .background. It is a TIFF with the 720x460 one and the double.

    pip install ds_store mac_alias
    python3 ui/dmg/base.py sky.tiff
"""
import sys,os,subprocess,shutil,plistlib
from ds_store import DSStore
from mac_alias import Alias,Bookmark
R=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))+'/'; T=R+'.dev/base'; sky=os.path.abspath(sys.argv[1]); tall=492    # the bar of the window is 32
shutil.rmtree(T,ignore_errors=True); F=T+'/files'; os.makedirs(F+'/.background'); os.symlink('/Applications',F+'/Applications')
shutil.copy(sky,F+'/.background/sky.tiff'); shutil.copy(R+'ui/icon.icns',F+'/.VolumeIcon.icns'); D=T+'/d.dmg'
q=lambda *a:subprocess.run(a,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
q('hdiutil','create','-volname','Astral','-srcfolder',F,'-fs','HFS+','-format','UDRW','-size','12m',D)
o=subprocess.run(['hdiutil','attach',D,'-nobrowse','-noautoopen'],capture_output=True,text=True).stdout; M=[l.split('\t')[-1].strip() for l in o.splitlines() if '/Volumes/' in l][0]
try:
    assert M=='/Volumes/Astral',M
    b=M+'/.background/sky.tiff'
    with DSStore.open(M+'/.DS_Store','w+') as d:
        d['.']['vSrn']=('long',1)
        d['.']['bwsp']=dict(ShowStatusBar=False,WindowBounds='{{%d, %d}, {720, %d}}'%(300,180,tall),ContainerShowSidebar=False,SidebarWidth=0,ShowTabView=False,ShowToolbar=False,ShowPathbar=False,ShowSidebar=False)
        d['.']['icvp']=dict(viewOptionsVersion=1,backgroundType=2,backgroundImageAlias=Alias.for_file(b).to_bytes(),backgroundColorRed=0.0,backgroundColorGreen=0.0,backgroundColorBlue=0.0,gridOffsetX=0.0,gridOffsetY=0.0,gridSpacing=100.0,arrangeBy='none',showIconPreview=False,showItemInfo=False,labelOnBottom=True,textSize=10.0,iconSize=128.0,scrollPositionX=0.0,scrollPositionY=0.0)
        d['.']['pBBk']=Bookmark.for_file(b)
        d['Astral.app']['Iloc']=(176,212); d['Applications']['Iloc']=(544,212)
        for n in('.background','.VolumeIcon.icns','.DS_Store','.fseventsd'): d[n]['Iloc']=(360,900)
    os.sync(); q('xcrun','SetFile','-a','C',M)
finally: q('hdiutil','detach',M)
q('hdiutil','convert',D,'-format','UDZO','-ov','-o',R+'ui/dmg/base.dmg'); shutil.rmtree(T); print(os.path.getsize(R+'ui/dmg/base.dmg'),'bytes')
